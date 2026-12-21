import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWrite, canonicalizePathDeep } from '../shared-lock.mjs';
import { assertSafeName } from './common.mjs';

export const DEFAULT_AGY_PLUGIN_NAME = 'purge-tank';
export const AGY_RULE_MAX_BYTES = 24000;
export const AGY_RULE_SAFE_SPLIT_BYTES = 23500;

const AGY_PLUGIN_VERSION = '2.2.2';
const ALLOWED_TAIL_MODES = new Set(['per-turn', 'session-start', 'off']);

function makeError(message, status = 400, code = '') {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function sha256Hex(text) {
  return createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

export function resolveAgyConfigDir(agyConfigDir) {
  return path.resolve(agyConfigDir || process.env.AGY_CONFIG_DIR || path.join(os.homedir(), '.gemini', 'config'));
}

function normalizeTailMode(tailMode) {
  const mode = tailMode === undefined || tailMode === null ? 'per-turn' : tailMode;
  if (typeof mode !== 'string' || !ALLOWED_TAIL_MODES.has(mode)) {
    throw makeError(
      `Invalid tailMode: ${String(mode)}. Expected one of: per-turn, session-start, off`,
      400,
      'INVALID_TAIL_MODE',
    );
  }
  return mode;
}

function isStrictlyInside(parentDir, childDir) {
  const rel = path.relative(parentDir, childDir);
  return Boolean(rel && rel !== '.' && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveSafePluginPaths(agyConfigDir, pluginName = DEFAULT_AGY_PLUGIN_NAME) {
  const rawName = pluginName === undefined || pluginName === null ? DEFAULT_AGY_PLUGIN_NAME : pluginName;
  const safeName = assertSafeName(rawName, 'pluginName');
  const resolvedConfigDir = resolveAgyConfigDir(agyConfigDir);
  const pluginsRoot = path.resolve(resolvedConfigDir, 'plugins');
  const pluginDir = path.resolve(pluginsRoot, safeName);

  if (!isStrictlyInside(pluginsRoot, pluginDir) || path.dirname(pluginDir) !== pluginsRoot) {
    throw makeError(`Unsafe plugin directory path outside plugins root: ${pluginDir}`, 400, 'UNSAFE_PLUGIN_PATH');
  }

  const canonRoot = canonicalizePathDeep(pluginsRoot);
  const canonPlugin = canonicalizePathDeep(pluginDir);
  if (!isStrictlyInside(canonRoot, canonPlugin) || path.dirname(canonPlugin) !== canonRoot) {
    throw makeError(`Unsafe canonical plugin path outside plugins root: ${canonPlugin}`, 400, 'UNSAFE_PLUGIN_PATH');
  }

  try {
    const st = fs.lstatSync(pluginDir);
    if (st.isSymbolicLink()) {
      throw makeError(`Refusing to operate on symlinked plugin directory: ${pluginDir}`, 400, 'UNSAFE_PLUGIN_PATH');
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }

  return {
    agyConfigDir: resolvedConfigDir,
    pluginsRoot,
    pluginDir,
    pluginName: safeName,
  };
}

function findLargestBoundarySplit(text, sep, maxBytes, startOffset = 0) {
  let bestEnd = 0;
  let searchFrom = startOffset;
  while (searchFrom < text.length) {
    const idx = text.indexOf(sep, searchFrom);
    if (idx === -1) break;
    if (idx > 0) {
      const candidateBytes = Buffer.byteLength(text.slice(0, idx), 'utf8');
      if (candidateBytes <= maxBytes) {
        bestEnd = idx;
      } else {
        break;
      }
    }
    searchFrom = idx + sep.length;
  }
  return bestEnd;
}

function findCodepointSplitEnd(text, maxBytes) {
  let accBytes = 0;
  let endIdx = 0;
  for (const ch of text) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (accBytes + chBytes > maxBytes) {
      break;
    }
    accBytes += chBytes;
    endIdx += ch.length;
  }
  return endIdx;
}

export function splitForAgyRuleBudget(rawText, maxBytes = AGY_RULE_SAFE_SPLIT_BYTES) {
  const text = rawText === undefined || rawText === null ? '' : String(rawText);
  const parsedMax = maxBytes === undefined || maxBytes === null ? AGY_RULE_SAFE_SPLIT_BYTES : Number(maxBytes);
  const budget = Number.isFinite(parsedMax)
    ? Math.max(0, Math.min(AGY_RULE_MAX_BYTES, Math.floor(parsedMax)))
    : AGY_RULE_SAFE_SPLIT_BYTES;

  if (!text) {
    return {
      ruleText: '',
      overflowText: '',
      ruleBytes: 0,
      overflowBytes: 0,
      truncated: false,
      warnings: [],
    };
  }

  const totalBytes = Buffer.byteLength(text, 'utf8');
  if (totalBytes <= budget) {
    return {
      ruleText: text,
      overflowText: '',
      ruleBytes: totalBytes,
      overflowBytes: 0,
      truncated: false,
      warnings: [],
    };
  }

  if (budget === 0) {
    return {
      ruleText: '',
      overflowText: text,
      ruleBytes: 0,
      overflowBytes: totalBytes,
      truncated: true,
      warnings: [
        `AGY rule budget is 0 bytes; routed all ${totalBytes} bytes to SessionStart overflow injection.`,
      ],
    };
  }

  let splitIdx = findLargestBoundarySplit(text, '\n\n', budget, 0);
  const paraBytes = splitIdx > 0 ? Buffer.byteLength(text.slice(0, splitIdx), 'utf8') : 0;

  if (splitIdx === 0 || paraBytes < Math.floor(budget * 0.6)) {
    const lineSplit = findLargestBoundarySplit(text, '\n', budget, splitIdx);
    if (lineSplit > splitIdx) {
      splitIdx = lineSplit;
    }
  }

  let ruleText;
  let overflowText;
  if (splitIdx > 0) {
    ruleText = text.slice(0, splitIdx);
    overflowText = text.slice(splitIdx).replace(/^\n+/, '');
  } else {
    const charEnd = findCodepointSplitEnd(text, budget);
    ruleText = text.slice(0, charEnd);
    overflowText = text.slice(charEnd);
  }

  const ruleBytes = Buffer.byteLength(ruleText, 'utf8');
  const overflowBytes = Buffer.byteLength(overflowText, 'utf8');
  const warnings = [];
  if (overflowBytes > 0) {
    warnings.push(
      `AGY rule exceeded ${budget} byte budget (${totalBytes} bytes); wrote ${ruleBytes} bytes to rules/AGENTS.md and moved ${overflowBytes} bytes to SessionStart overflow.`,
    );
  }

  return {
    ruleText,
    overflowText,
    ruleBytes,
    overflowBytes,
    truncated: overflowBytes > 0,
    warnings,
  };
}

export function buildAgyHookScript() {
  return `#!/usr/bin/env node
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_CACHE_ENTRIES = 64;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function readDedupeCache(cachePath) {
  const raw = readJsonSafe(cachePath);
  const out = Object.create(null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const entry = raw[key];
    if (entry && typeof entry === 'object' && typeof entry.turnHash === 'string') {
      out[key] = {
        turnHash: entry.turnHash,
        updatedAt: Number(entry.updatedAt) || 0,
      };
    }
  }
  return out;
}

function writeDedupeCacheBestEffort(cachePath, cache) {
  try {
    const entries = Object.entries(cache)
      .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
      .slice(0, MAX_CACHE_ENTRIES);
    const pruned = {};
    for (const [k, v] of entries) {
      if (!FORBIDDEN_KEYS.has(k)) {
        pruned[k] = v;
      }
    }
    const dir = path.dirname(cachePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, \`.tmp-agy-dedupe-\${process.pid}-\${Date.now()}.json\`);
    fs.writeFileSync(tmp, JSON.stringify(pruned), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, cachePath);
  } catch {
    // Best-effort cache write; never block or fail the hook.
  }
}

function respond(payload) {
  process.stdout.write(JSON.stringify(payload) + '\\n');
}

async function main() {
  const rawStdin = await readStdin();
  let input = {};
  if (rawStdin.trim()) {
    try {
      const parsed = JSON.parse(rawStdin);
      if (parsed && typeof parsed === 'object') {
        input = parsed;
      }
    } catch {
      respond({});
      return;
    }
  }

  const pluginRoot = process.env.PLUGIN_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const state = readJsonSafe(path.join(pluginRoot, 'state.json'));
  if (!state || state.enabled !== true) {
    respond({});
    return;
  }

  const hookEventName = String(input.hookEventName || '');

  if (hookEventName === 'SessionStart') {
    const injectSteps = [];
    if (typeof state.headOverflow === 'string' && state.headOverflow.length > 0) {
      injectSteps.push({ systemMessage: { systemMessage: state.headOverflow } });
    }
    if (state.tailMode === 'session-start' && typeof state.tailText === 'string' && state.tailText.length > 0) {
      injectSteps.push({ systemMessage: { systemMessage: state.tailText } });
    }
    respond(injectSteps.length > 0 ? { injectSteps } : {});
    return;
  }

  if (hookEventName === 'PreInvocation') {
    if (state.tailMode !== 'per-turn' || typeof state.tailText !== 'string' || state.tailText.length === 0) {
      respond({});
      return;
    }
    const dataDir = process.env.PLUGIN_DATA || os.tmpdir();
    const cachePath = path.join(dataDir, 'purge-tank-agy-dedupe.json');
    const rawConvKey = String(input.conversationId || 'default');
    const convKey = FORBIDDEN_KEYS.has(rawConvKey) ? 'default' : rawConvKey;
    const turnHash = createHash('sha256')
      .update(String(input.lastUserInput ?? '') + '\\0' + String(state.sha256 || ''), 'utf8')
      .digest('hex');

    const cache = readDedupeCache(cachePath);
    if (Object.hasOwn(cache, convKey) && cache[convKey].turnHash === turnHash) {
      respond({});
      return;
    }

    cache[convKey] = { turnHash, updatedAt: Date.now() };
    writeDedupeCacheBestEffort(cachePath, cache);
    respond({ injectSteps: [{ systemMessage: { systemMessage: state.tailText } }] });
    return;
  }

  respond({});
}

main().catch(() => {
  respond({});
});
`;
}

function removeDirIfEmpty(dirPath) {
  try {
    if (fs.existsSync(dirPath) && fs.readdirSync(dirPath).length === 0) {
      fs.rmdirSync(dirPath);
    }
  } catch {
    // Ignore cleanup errors for optional empty directories.
  }
}

function buildPluginManifest(pluginName, enabled) {
  const manifest = {
    name: pluginName,
    version: AGY_PLUGIN_VERSION,
  };
  if (!enabled) {
    manifest.disabled = true;
  }
  return manifest;
}

function buildHooksConfig(pluginName, enabled) {
  const escapedExec = process.execPath.replace(/"/g, '\\"');
  const command = `"${escapedExec}" ./hooks/inject.mjs`;
  return {
    [pluginName]: {
      enabled,
      SessionStart: [
        {
          type: 'command',
          command,
          timeout: 10,
        },
      ],
      PreInvocation: [
        {
          type: 'command',
          command,
          timeout: 10,
        },
      ],
    },
  };
}

function applyAgyTarget(compiled, opts = {}) {
  if (!compiled || typeof compiled !== 'object') {
    throw makeError('Compiled preset payload is required', 400, 'INVALID_COMPILED');
  }

  const {
    agyConfigDir,
    pluginDir,
    pluginName,
  } = resolveSafePluginPaths(opts.agyConfigDir, opts.pluginName);

  const enabled = opts.enabled !== false;
  const installHooks = opts.installHooks !== false;
  const dryRun = Boolean(opts.dryRun);
  const tailMode = normalizeTailMode(opts.tailMode);

  const headText = String(compiled.headText || '');
  const tailText = String(compiled.tailText || '');
  const subagentText = String(compiled.subagentText || '');
  const presetId = compiled.presetId ?? null;
  const presetName = compiled.presetName ?? null;
  const sha256 = String(
    compiled.sha256
      || sha256Hex(JSON.stringify([presetId, headText, tailText, subagentText])),
  );

  const split = splitForAgyRuleBudget(headText, opts.maxRuleBytes ?? AGY_RULE_SAFE_SPLIT_BYTES);
  const warnings = [...split.warnings];
  if (!installHooks && split.overflowBytes > 0) {
    warnings.push('installHooks is false; headOverflow text will not be injected at SessionStart.');
  }
  if (!installHooks && tailMode !== 'off' && tailText.length > 0) {
    warnings.push(`installHooks is false; tailMode="${tailMode}" injection will not run.`);
  }

  const pluginJsonPath = path.join(pluginDir, 'plugin.json');
  const stateJsonPath = path.join(pluginDir, 'state.json');
  const rulesDir = path.join(pluginDir, 'rules');
  const rulesFilePath = path.join(rulesDir, 'AGENTS.md');
  const hooksDir = path.join(pluginDir, 'hooks');
  const hooksJsonPath = path.join(pluginDir, 'hooks.json');
  const hookScriptPath = path.join(hooksDir, 'inject.mjs');

  const plannedFiles = [pluginJsonPath, stateJsonPath];
  if (enabled && split.ruleText.length > 0) {
    plannedFiles.push(rulesFilePath);
  }
  if (installHooks) {
    plannedFiles.push(hooksJsonPath, hookScriptPath);
  }

  const headBytes = Buffer.byteLength(headText, 'utf8');
  const ruleBytes = split.ruleBytes;
  const overflowBytes = split.overflowBytes;

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      agyConfigDir,
      pluginDir,
      pluginName,
      enabled,
      tailMode,
      installHooks,
      presetId,
      presetName,
      sha256,
      headBytes,
      ruleBytes,
      overflowBytes,
      plannedFiles,
      warnings,
    };
  }

  const statePayload = {
    version: 1,
    enabled,
    presetId,
    presetName,
    tailMode,
    installHooks,
    headBytes,
    ruleBytes,
    headOverflow: split.overflowText,
    tailText,
    subagentText,
    sha256,
    updatedAt: new Date().toISOString(),
  };

  fs.mkdirSync(pluginDir, { recursive: true });
  atomicWrite(pluginJsonPath, JSON.stringify(buildPluginManifest(pluginName, enabled), null, 2) + '\n', 0o644);
  atomicWrite(stateJsonPath, JSON.stringify(statePayload, null, 2) + '\n', 0o600);

  if (enabled && split.ruleText.length > 0) {
    fs.mkdirSync(rulesDir, { recursive: true });
    atomicWrite(rulesFilePath, split.ruleText, 0o644);
  } else {
    fs.rmSync(rulesFilePath, { force: true });
    removeDirIfEmpty(rulesDir);
  }

  if (installHooks) {
    fs.mkdirSync(hooksDir, { recursive: true });
    atomicWrite(hookScriptPath, buildAgyHookScript(), 0o755);
    atomicWrite(hooksJsonPath, JSON.stringify(buildHooksConfig(pluginName, enabled), null, 2) + '\n', 0o644);
  } else {
    fs.rmSync(hooksJsonPath, { force: true });
    fs.rmSync(hookScriptPath, { force: true });
    removeDirIfEmpty(hooksDir);
  }

  return {
    ok: true,
    dryRun: false,
    agyConfigDir,
    pluginDir,
    pluginName,
    enabled,
    tailMode,
    installHooks,
    presetId,
    presetName,
    sha256,
    headBytes,
    ruleBytes,
    overflowBytes,
    writtenFiles: plannedFiles,
    warnings,
  };
}

export function installAgyTarget(compiled, opts = {}) {
  return applyAgyTarget(compiled, opts);
}

export function syncAgyTarget(compiled, opts = {}) {
  return applyAgyTarget(compiled, opts);
}

export function uninstallAgyTarget(opts = {}) {
  const {
    agyConfigDir,
    pluginDir,
    pluginName,
  } = resolveSafePluginPaths(opts.agyConfigDir, opts.pluginName);
  const dryRun = Boolean(opts.dryRun);
  const existed = fs.existsSync(pluginDir);

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      removed: false,
      existed,
      agyConfigDir,
      pluginDir,
      pluginName,
    };
  }

  if (existed) {
    fs.rmSync(pluginDir, { recursive: true, force: true });
  }

  return {
    ok: true,
    dryRun: false,
    removed: existed,
    existed,
    agyConfigDir,
    pluginDir,
    pluginName,
  };
}

function readJsonIfExists(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return { exists: true, valid: true, value: JSON.parse(raw) };
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return { exists: false, valid: false, value: null };
    }
    return { exists: true, valid: false, value: null, error: err.message };
  }
}

export function inspectAgyTarget(opts = {}) {
  const {
    agyConfigDir,
    pluginDir,
    pluginName,
  } = resolveSafePluginPaths(opts.agyConfigDir, opts.pluginName);

  const pluginJsonPath = path.join(pluginDir, 'plugin.json');
  const stateJsonPath = path.join(pluginDir, 'state.json');
  const rulesFilePath = path.join(pluginDir, 'rules', 'AGENTS.md');
  const hooksJsonPath = path.join(pluginDir, 'hooks.json');
  const hookScriptPath = path.join(pluginDir, 'hooks', 'inject.mjs');

  const pluginRes = readJsonIfExists(pluginJsonPath);
  const stateRes = readJsonIfExists(stateJsonPath);
  const hooksRes = readJsonIfExists(hooksJsonPath);

  let rulesExists = false;
  let ruleBytes = 0;
  try {
    const st = fs.statSync(rulesFilePath);
    if (st.isFile()) {
      rulesExists = true;
      ruleBytes = st.size;
    }
  } catch {
    // Missing rules file.
  }

  const hookScriptExists = fs.existsSync(hookScriptPath);
  const installed = fs.existsSync(pluginDir) && pluginRes.exists;
  const enabled = pluginRes.valid
    ? pluginRes.value?.disabled !== true
    : Boolean(stateRes.valid && stateRes.value?.enabled === true);

  return {
    ok: true,
    installed,
    agyConfigDir,
    pluginDir,
    pluginName,
    enabled,
    pluginJson: pluginRes.valid ? pluginRes.value : null,
    state: stateRes.valid ? stateRes.value : null,
    rules: {
      exists: rulesExists,
      path: rulesFilePath,
      bytes: ruleBytes,
      withinLimit: ruleBytes <= AGY_RULE_MAX_BYTES,
    },
    hooks: {
      exists: hooksRes.exists,
      path: hooksJsonPath,
      scriptExists: hookScriptExists,
      scriptPath: hookScriptPath,
      config: hooksRes.valid ? hooksRes.value : null,
    },
  };
}

function runHookProbe(hookScriptPath, pluginDir, pluginDataDir, payload) {
  const res = spawnSync(process.execPath, [hookScriptPath], {
    cwd: pluginDir,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 10000,
    env: {
      ...process.env,
      PLUGIN_ROOT: pluginDir,
      PLUGIN_DATA: pluginDataDir,
    },
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`Hook exited with status ${res.status}: ${res.stderr || res.stdout}`);
  }
  return JSON.parse((res.stdout || '').trim() || '{}');
}

export function verifyAgyTarget(opts = {}) {
  const {
    agyConfigDir,
    pluginDir,
    pluginName,
  } = resolveSafePluginPaths(opts.agyConfigDir, opts.pluginName);
  const runLiveCli = opts.runLiveCli !== false;

  const checks = [];
  const errors = [];
  const warnings = [];
  const record = (name, ok, detail = '', extra = {}) => {
    checks.push({ name, ok, detail, ...extra });
    if (!ok) errors.push(`${name}: ${detail}`);
  };

  if (!fs.existsSync(pluginDir)) {
    record('plugin-dir', false, `Plugin directory does not exist: ${pluginDir}`);
    return {
      ok: false,
      agyConfigDir,
      pluginDir,
      pluginName,
      checks,
      errors,
      warnings,
      liveCli: null,
    };
  }
  record('plugin-dir', true, pluginDir);

  const pluginRes = readJsonIfExists(path.join(pluginDir, 'plugin.json'));
  const pluginOk = Boolean(
    pluginRes.exists
    && pluginRes.valid
    && pluginRes.value
    && typeof pluginRes.value === 'object'
    && pluginRes.value.name === pluginName
    && typeof pluginRes.value.version === 'string'
    && pluginRes.value.version.length > 0,
  );
  record('plugin-json', pluginOk, pluginOk ? 'valid plugin.json' : 'missing or invalid plugin.json');

  const stateRes = readJsonIfExists(path.join(pluginDir, 'state.json'));
  const state = stateRes.valid ? stateRes.value : null;
  const stateOk = Boolean(stateRes.exists && state && state.version === 1);
  record('state-json', stateOk, stateOk ? 'valid state.json' : 'missing or invalid state.json');

  const rulesPath = path.join(pluginDir, 'rules', 'AGENTS.md');
  const rulesExists = fs.existsSync(rulesPath);
  if (state) {
    if (state.enabled === true && Number(state.ruleBytes) > 0) {
      if (!rulesExists) {
        record('rules-file', false, 'expected rules/AGENTS.md when enabled with non-empty ruleBytes');
      } else {
        const actualBytes = Buffer.byteLength(fs.readFileSync(rulesPath, 'utf8'), 'utf8');
        const withinLimit = actualBytes <= AGY_RULE_MAX_BYTES;
        record(
          'rules-file',
          withinLimit,
          withinLimit ? `${actualBytes} <= ${AGY_RULE_MAX_BYTES} bytes` : `${actualBytes} exceeds ${AGY_RULE_MAX_BYTES} bytes`,
        );
      }
    } else {
      record(
        'rules-file',
        !rulesExists,
        !rulesExists ? 'rules/AGENTS.md absent as expected' : 'rules/AGENTS.md should be removed when disabled or empty',
      );
    }
  }

  const hooksJsonPath = path.join(pluginDir, 'hooks.json');
  const hookScriptPath = path.join(pluginDir, 'hooks', 'inject.mjs');
  const installHooks = state ? state.installHooks !== false : true;

  if (installHooks) {
    const hooksRes = readJsonIfExists(hooksJsonPath);
    const hookBlock = hooksRes.valid && hooksRes.value ? hooksRes.value[pluginName] : null;
    const hooksSchemaOk = Boolean(
      hooksRes.exists
      && hooksRes.valid
      && !Object.hasOwn(hooksRes.value || {}, 'hooks')
      && hookBlock
      && Array.isArray(hookBlock.SessionStart)
      && hookBlock.SessionStart.length > 0
      && Array.isArray(hookBlock.PreInvocation)
      && hookBlock.PreInvocation.length > 0,
    );
    record('hooks-json', hooksSchemaOk, hooksSchemaOk ? 'valid named-hook hooks.json' : 'missing or invalid hooks.json');

    const scriptExists = fs.existsSync(hookScriptPath);
    record('hook-script', scriptExists, scriptExists ? hookScriptPath : 'missing hooks/inject.mjs');

    if (scriptExists && state) {
      const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-verify-hook-'));
      try {
        const sessionOut = runHookProbe(hookScriptPath, pluginDir, tmpData, {
          hookEventName: 'SessionStart',
          conversationId: 'verify-conv-1',
          lastUserInput: 'init',
        });
        const expectedSessionSteps = [];
        if (state.enabled === true) {
          if (typeof state.headOverflow === 'string' && state.headOverflow.length > 0) {
            expectedSessionSteps.push(state.headOverflow);
          }
          if (state.tailMode === 'session-start' && typeof state.tailText === 'string' && state.tailText.length > 0) {
            expectedSessionSteps.push(state.tailText);
          }
        }
        const actualSessionMsgs = Array.isArray(sessionOut?.injectSteps)
          ? sessionOut.injectSteps.map((s) => s?.systemMessage?.systemMessage)
          : [];
        const sessionOk = JSON.stringify(actualSessionMsgs) === JSON.stringify(expectedSessionSteps);
        record('hook-session-start', sessionOk, sessionOk ? `${actualSessionMsgs.length} step(s)` : `unexpected SessionStart output`);

        const expectPerTurn = Boolean(state.enabled === true && state.tailMode === 'per-turn' && state.tailText);
        const turn1Inv1 = runHookProbe(hookScriptPath, pluginDir, tmpData, {
          hookEventName: 'PreInvocation',
          conversationId: 'verify-conv-1',
          lastUserInput: 'turn-1',
          invocationNum: 1,
        });
        const turn1Inv1Ok = expectPerTurn
          ? turn1Inv1?.injectSteps?.[0]?.systemMessage?.systemMessage === state.tailText
          : Object.keys(turn1Inv1 || {}).length === 0;
        record('hook-pre-invocation-turn1-inv1', turn1Inv1Ok, turn1Inv1Ok ? 'matched expected output' : 'unexpected turn 1 inv 1 output');

        const turn1Inv2 = runHookProbe(hookScriptPath, pluginDir, tmpData, {
          hookEventName: 'PreInvocation',
          conversationId: 'verify-conv-1',
          lastUserInput: 'turn-1',
          invocationNum: 2,
        });
        const turn1Inv2Ok = Object.keys(turn1Inv2 || {}).length === 0;
        record('hook-pre-invocation-dedupe', turn1Inv2Ok, turn1Inv2Ok ? 'deduplicated within same turn' : 'expected {} on duplicate invocation');

        const turn2Inv1 = runHookProbe(hookScriptPath, pluginDir, tmpData, {
          hookEventName: 'PreInvocation',
          conversationId: 'verify-conv-1',
          lastUserInput: 'turn-2',
          invocationNum: 1,
        });
        const turn2Inv1Ok = expectPerTurn
          ? turn2Inv1?.injectSteps?.[0]?.systemMessage?.systemMessage === state.tailText
          : Object.keys(turn2Inv1 || {}).length === 0;
        record('hook-pre-invocation-turn2', turn2Inv1Ok, turn2Inv1Ok ? 'fired on new user turn' : 'unexpected turn 2 output');
      } catch (err) {
        record('hook-exec', false, err.message);
      } finally {
        fs.rmSync(tmpData, { recursive: true, force: true });
      }
    }
  } else {
    record('hooks-omitted', !fs.existsSync(hooksJsonPath), !fs.existsSync(hooksJsonPath) ? 'hooks.json absent' : 'unexpected hooks.json');
  }

  let liveCli = null;
  if (runLiveCli) {
    const cliRes = spawnSync('agy', ['plugin', 'validate', '--strict', '--json', pluginDir], {
      encoding: 'utf8',
      timeout: 15000,
    });
    if (cliRes.error && cliRes.error.code === 'ENOENT') {
      liveCli = { available: false, skipped: true };
      record('agy-cli-validate', true, 'agy binary not found on PATH; skipped', { skipped: true });
    } else {
      let report = null;
      try {
        report = JSON.parse(cliRes.stdout || '{}');
      } catch {
        report = null;
      }
      const findings = Array.isArray(report?.findings) ? report.findings : [];
      const blocking = findings.filter((f) => f.severity === 'error' || f.severity === 'warning');
      const cliOk = cliRes.status === 0 && blocking.length === 0;
      liveCli = {
        available: true,
        skipped: false,
        status: cliRes.status,
        findings,
      };
      if (!cliOk) {
        const msg = blocking.length > 0
          ? blocking.map((f) => `${f.severity}(${f.file}): ${f.message}`).join('; ')
          : (cliRes.stderr || cliRes.stdout || `exit ${cliRes.status}`);
        record('agy-cli-validate', false, msg);
      } else {
        record('agy-cli-validate', true, 'passed agy plugin validate --strict --json');
      }
    }
  }

  return {
    ok: errors.length === 0,
    agyConfigDir,
    pluginDir,
    pluginName,
    checks,
    errors,
    warnings,
    liveCli,
  };
}
