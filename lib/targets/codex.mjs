import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWrite } from '../shared-lock.mjs';
import { assertSafeName } from './common.mjs';

export const DEFAULT_CODEX_PROFILE = 'purge-tank';
export const CODEX_AGENTS_MAX_BYTES = 32 * 1024;
export const MANAGED_BEGIN = '<!-- dsh-purge-tank:begin -->';
export const MANAGED_END = '<!-- dsh-purge-tank:end -->';

const ALLOWED_MODES = new Set(['profile', 'agents', 'both', 'replace', 'hooks-only']);
const ALLOWED_TAIL_MODES = new Set(['per-turn', 'session-start', 'off']);

function makeError(message, status = 400, code = '') {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readUtf8IfExists(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

function readStateIfValid(statePath) {
  const raw = readUtf8IfExists(statePath);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function getPaths(codexHome, profileName) {
  const purgeTankDir = path.join(codexHome, 'purge-tank');
  return {
    purgeTankDir,
    statePath: path.join(purgeTankDir, 'state.json'),
    headMdPath: path.join(purgeTankDir, 'head.md'),
    tailMdPath: path.join(purgeTankDir, 'tail.md'),
    hookScriptPath: path.join(purgeTankDir, 'codex-hook.mjs'),
    profileConfigPath: path.join(codexHome, `${profileName}.config.toml`),
    agentsMdPath: path.join(codexHome, 'AGENTS.md'),
    hooksJsonPath: path.join(codexHome, 'hooks.json'),
  };
}

function encodeTomlString(value) {
  return JSON.stringify(String(value ?? '')).replace(/\x7f/g, '\\u007F');
}

function validateOptions({ mode, tailMode, profileName }) {
  if (!ALLOWED_MODES.has(mode)) {
    throw makeError(
      `Unsupported Codex mode "${mode}"; expected one of: ${[...ALLOWED_MODES].join(', ')}`,
      400,
      'INVALID_MODE',
    );
  }
  if (!ALLOWED_TAIL_MODES.has(tailMode)) {
    throw makeError(
      `Unsupported tailMode "${tailMode}"; expected one of: ${[...ALLOWED_TAIL_MODES].join(', ')}`,
      400,
      'INVALID_TAIL_MODE',
    );
  }
  assertSafeName(profileName, 'profileName');
}

export function resolveCodexHome(codexHome) {
  return path.resolve(codexHome || process.env.CODEX_HOME || path.join(os.homedir(), '.codex'));
}

export function buildCodexHookScript() {
  return `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function emit(payload) {
  process.stdout.write(JSON.stringify(payload) + '\\n');
}

async function main() {
  try {
    const rawInput = await readStdin();
    let input = {};
    if (rawInput && rawInput.trim()) {
      input = JSON.parse(rawInput);
    }

    const eventName = input?.hook_event_name || input?.hookEventName || '';
    const statePath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'state.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));

    if (!state || state.enabled !== true) {
      emit({});
      return;
    }

    if (eventName === 'UserPromptSubmit') {
      if (state.tailMode === 'per-turn' && typeof state.tailText === 'string' && state.tailText.length > 0) {
        emit({
          hookSpecificOutput: {
            hookEventName: 'UserPromptSubmit',
            additionalContext: state.tailText,
          },
        });
        return;
      }
      emit({});
      return;
    }

    if (eventName === 'SessionStart') {
      const parts = [];
      if (state.mode === 'hooks-only' && typeof state.headText === 'string' && state.headText.length > 0) {
        parts.push(state.headText);
      }
      if (state.tailMode === 'session-start' && typeof state.tailText === 'string' && state.tailText.length > 0) {
        parts.push(state.tailText);
      }
      const additionalContext = parts.join('\\n\\n');
      if (additionalContext.length > 0) {
        emit({
          hookSpecificOutput: {
            hookEventName: 'SessionStart',
            additionalContext,
          },
        });
        return;
      }
      emit({});
      return;
    }

    emit({});
  } catch {
    emit({});
  }
}

main();
`;
}

function findAgentsMarkers(content) {
  const beginIdx = content.indexOf(MANAGED_BEGIN);
  const endIdx = content.indexOf(MANAGED_END);

  if (beginIdx === -1 && endIdx === -1) {
    return { hasMarkers: false, beginIdx: -1, endIdx: -1 };
  }
  if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
    throw makeError(
      'AGENTS.md contains unmatched or reversed dsh-purge-tank markers; refusing to modify',
      409,
      'CORRUPT_AGENTS_MARKERS',
    );
  }
  const extraBegin = content.indexOf(MANAGED_BEGIN, beginIdx + MANAGED_BEGIN.length);
  const extraEnd = content.indexOf(MANAGED_END, endIdx + MANAGED_END.length);
  if (extraBegin !== -1 || extraEnd !== -1) {
    throw makeError(
      'AGENTS.md contains duplicate dsh-purge-tank markers; refusing to modify',
      409,
      'CORRUPT_AGENTS_MARKERS',
    );
  }
  return { hasMarkers: true, beginIdx, endIdx };
}

function planAgentsMdUpdate(agentsMdPath, purgeTankDir, { insert, headText }) {
  const existing = readUtf8IfExists(agentsMdPath);
  const warnings = [];

  if (insert) {
    const managedBlock = `${MANAGED_BEGIN}\n${headText}\n${MANAGED_END}`;
    if (existing === null) {
      const nextContent = `${managedBlock}\n`;
      if (Buffer.byteLength(nextContent, 'utf8') > CODEX_AGENTS_MAX_BYTES) {
        warnings.push(`AGENTS.md exceeds ${CODEX_AGENTS_MAX_BYTES} bytes (${Buffer.byteLength(nextContent, 'utf8')} bytes)`);
      }
      return { action: 'write', nextContent, backupPath: null, existingContent: null, warnings };
    }

    const { hasMarkers, beginIdx, endIdx } = findAgentsMarkers(existing);
    let nextContent;
    let backupPath = null;

    if (hasMarkers) {
      nextContent = existing.slice(0, beginIdx) + managedBlock + existing.slice(endIdx + MANAGED_END.length);
    } else {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      backupPath = path.join(purgeTankDir, `AGENTS.md.bak-${stamp}`);
      if (existing === '') {
        nextContent = `${managedBlock}\n`;
      } else {
        const base = existing.endsWith('\n') ? existing : `${existing}\n`;
        nextContent = base.endsWith('\n\n')
          ? `${base}${managedBlock}\n`
          : `${base}\n${managedBlock}\n`;
      }
    }

    if (Buffer.byteLength(nextContent, 'utf8') > CODEX_AGENTS_MAX_BYTES) {
      warnings.push(`AGENTS.md exceeds ${CODEX_AGENTS_MAX_BYTES} bytes (${Buffer.byteLength(nextContent, 'utf8')} bytes)`);
    }

    return {
      action: nextContent === existing ? 'unchanged' : 'update',
      nextContent,
      backupPath,
      existingContent: existing,
      warnings,
    };
  }

  // Strip managed block if present
  if (existing === null) {
    return { action: 'unchanged', nextContent: null, backupPath: null, existingContent: null, warnings };
  }

  const { hasMarkers, beginIdx, endIdx } = findAgentsMarkers(existing);
  if (!hasMarkers) {
    return { action: 'unchanged', nextContent: null, backupPath: null, existingContent: existing, warnings };
  }

  const before = existing.slice(0, beginIdx);
  const after = existing.slice(endIdx + MANAGED_END.length);

  if (before.trim() === '' && after.trim() === '') {
    return { action: 'delete', nextContent: null, backupPath: null, existingContent: existing, warnings };
  }

  let nextContent;
  if (after.trim() === '') {
    nextContent = `${before.replace(/\n+$/, '')}\n`;
  } else if (before.trim() === '') {
    nextContent = after.replace(/^\n+/, '');
  } else {
    nextContent = `${before.replace(/\n+$/, '')}\n\n${after.replace(/^\n+/, '')}`;
  }

  return {
    action: nextContent === existing ? 'unchanged' : 'update',
    nextContent,
    backupPath: null,
    existingContent: existing,
    warnings,
  };
}

function isManagedHookEntry(hook, hookScriptPath) {
  if (!isPlainObject(hook) || typeof hook.command !== 'string') return false;
  return (
    hook.command.includes('purge-tank/codex-hook.mjs')
    || hook.command.includes('purge-tank\\codex-hook.mjs')
    || hook.command.includes(hookScriptPath)
  );
}

function stripManagedGroups(groups, hookScriptPath) {
  const out = [];
  for (const group of groups) {
    if (!isPlainObject(group) || !Array.isArray(group.hooks)) {
      out.push(group);
      continue;
    }
    const remainingHooks = group.hooks.filter((h) => !isManagedHookEntry(h, hookScriptPath));
    if (remainingHooks.length === group.hooks.length) {
      out.push(group);
    } else if (remainingHooks.length > 0) {
      out.push({ ...group, hooks: remainingHooks });
    }
  }
  return out;
}

function countManagedEntries(groups, hookScriptPath) {
  if (!Array.isArray(groups)) return 0;
  let count = 0;
  for (const group of groups) {
    if (!isPlainObject(group) || !Array.isArray(group.hooks)) continue;
    for (const hook of group.hooks) {
      if (isManagedHookEntry(hook, hookScriptPath)) count += 1;
    }
  }
  return count;
}

function planHooksJsonUpdate(hooksJsonPath, { installHooks, hookScriptPath }) {
  const existingRaw = readUtf8IfExists(hooksJsonPath);
  let parsedExisting = null;

  if (existingRaw !== null) {
    try {
      parsedExisting = JSON.parse(existingRaw);
    } catch (err) {
      throw makeError(`Existing hooks.json is not valid JSON: ${err.message}`, 400, 'INVALID_HOOKS_JSON');
    }
    if (!isPlainObject(parsedExisting)) {
      throw makeError('Existing hooks.json must be a JSON object', 400, 'INVALID_HOOKS_JSON');
    }
    if (parsedExisting.hooks !== undefined && !isPlainObject(parsedExisting.hooks)) {
      throw makeError('Existing hooks.json "hooks" property must be an object', 400, 'INVALID_HOOKS_JSON');
    }
  }

  const root = parsedExisting ? structuredClone(parsedExisting) : {};
  const existingHooksObj = isPlainObject(root.hooks) ? root.hooks : {};

  for (const eventKey of ['SessionStart', 'UserPromptSubmit']) {
    if (existingHooksObj[eventKey] !== undefined && !Array.isArray(existingHooksObj[eventKey])) {
      throw makeError(`hooks.json hooks.${eventKey} must be an array`, 400, 'INVALID_HOOKS_JSON');
    }
  }

  const cleanedSessionStart = stripManagedGroups(existingHooksObj.SessionStart || [], hookScriptPath);
  const cleanedUserPromptSubmit = stripManagedGroups(existingHooksObj.UserPromptSubmit || [], hookScriptPath);

  if (installHooks) {
    const command = `"${process.execPath}" "${hookScriptPath}"`;
    const makeGroup = () => ({
      matcher: '',
      hooks: [{ type: 'command', command, timeout: 10 }],
    });
    const nextHooks = {
      ...existingHooksObj,
      SessionStart: [...cleanedSessionStart, makeGroup()],
      UserPromptSubmit: [...cleanedUserPromptSubmit, makeGroup()],
    };
    const nextRoot = { ...root, hooks: nextHooks };
    const nextRaw = `${JSON.stringify(nextRoot, null, 2)}\n`;

    if (parsedExisting && JSON.stringify(parsedExisting) === JSON.stringify(nextRoot)) {
      return { action: 'unchanged', nextRaw: existingRaw };
    }
    return {
      action: existingRaw === null ? 'write' : 'update',
      nextRaw,
    };
  }

  // Removing managed hooks
  if (existingRaw === null) {
    return { action: 'unchanged', nextRaw: null };
  }

  const nextHooks = { ...existingHooksObj };
  if (cleanedSessionStart.length > 0) {
    nextHooks.SessionStart = cleanedSessionStart;
  } else {
    delete nextHooks.SessionStart;
  }
  if (cleanedUserPromptSubmit.length > 0) {
    nextHooks.UserPromptSubmit = cleanedUserPromptSubmit;
  } else {
    delete nextHooks.UserPromptSubmit;
  }

  const nextRoot = { ...root };
  if (Object.keys(nextHooks).length > 0) {
    nextRoot.hooks = nextHooks;
  } else {
    delete nextRoot.hooks;
  }

  if (Object.keys(nextRoot).length === 0) {
    return { action: 'delete', nextRaw: null };
  }

  if (JSON.stringify(parsedExisting) === JSON.stringify(nextRoot)) {
    return { action: 'unchanged', nextRaw: existingRaw };
  }

  return {
    action: 'update',
    nextRaw: `${JSON.stringify(nextRoot, null, 2)}\n`,
  };
}

function buildProfileTomlContent({ enabled, mode, headText, headMdPath }) {
  if (!enabled || !headText) {
    return '# dsh-purge-tank disabled\n';
  }
  if (mode === 'replace') {
    return `model_instructions_file = ${encodeTomlString(headMdPath)}\n`;
  }
  return `developer_instructions = ${encodeTomlString(headText)}\n`;
}

function applyCodexState(compiled, opts = {}, { isSync = false } = {}) {
  const codexHome = resolveCodexHome(opts.codexHome);
  const existingState = readStateIfValid(path.join(codexHome, 'purge-tank', 'state.json'));

  const mode = opts.mode ?? (isSync ? existingState?.mode : undefined) ?? 'profile';
  const profileName = opts.profileName ?? (isSync ? existingState?.profileName : undefined) ?? DEFAULT_CODEX_PROFILE;
  const tailMode = opts.tailMode ?? (isSync ? existingState?.tailMode : undefined) ?? 'per-turn';
  const installHooks = opts.installHooks ?? (isSync ? existingState?.installHooks : undefined) ?? true;
  const enabled = opts.enabled ?? (isSync ? existingState?.enabled : undefined) ?? true;
  const dryRun = Boolean(opts.dryRun);

  validateOptions({ mode, tailMode, profileName });

  if (!isPlainObject(compiled)) {
    throw makeError('Compiled preset payload is required', 400, 'INVALID_COMPILED_PAYLOAD');
  }

  const headText = typeof compiled.headText === 'string' ? compiled.headText : '';
  const tailText = typeof compiled.tailText === 'string' ? compiled.tailText : '';
  const subagentText = typeof compiled.subagentText === 'string' ? compiled.subagentText : '';
  const paths = getPaths(codexHome, profileName);
  const warnings = [];
  const plannedFiles = [];

  const updatedAt = new Date().toISOString();
  const state = {
    version: 1,
    enabled: Boolean(enabled),
    presetId: compiled.presetId ?? null,
    presetName: compiled.presetName ?? null,
    mode,
    profileName,
    installHooks: Boolean(installHooks),
    tailMode,
    headText,
    tailText,
    subagentText,
    sha256: compiled.sha256 ?? null,
    updatedAt,
  };
  const stateRaw = `${JSON.stringify(state, null, 2)}\n`;
  plannedFiles.push({ path: paths.statePath, action: existingState ? 'update' : 'write' });
  plannedFiles.push({ path: paths.headMdPath, action: fs.existsSync(paths.headMdPath) ? 'update' : 'write' });
  plannedFiles.push({ path: paths.tailMdPath, action: fs.existsSync(paths.tailMdPath) ? 'update' : 'write' });

  const usesProfile = mode === 'profile' || mode === 'both' || mode === 'replace';
  let profileContent = null;
  if (usesProfile) {
    profileContent = buildProfileTomlContent({
      enabled: Boolean(enabled),
      mode,
      headText,
      headMdPath: paths.headMdPath,
    });
    plannedFiles.push({
      path: paths.profileConfigPath,
      action: fs.existsSync(paths.profileConfigPath) ? 'update' : 'write',
    });
  } else if (fs.existsSync(paths.profileConfigPath)) {
    plannedFiles.push({ path: paths.profileConfigPath, action: 'delete' });
  }

  let staleProfilePath = null;
  if (existingState?.profileName && existingState.profileName !== profileName) {
    try {
      assertSafeName(existingState.profileName, 'existing profileName');
      const candidate = path.join(codexHome, `${existingState.profileName}.config.toml`);
      if (fs.existsSync(candidate)) {
        staleProfilePath = candidate;
        plannedFiles.push({ path: staleProfilePath, action: 'delete' });
      }
    } catch {
      // Ignore unsafe historical state profile name
    }
  }

  const agentsPlan = planAgentsMdUpdate(paths.agentsMdPath, paths.purgeTankDir, {
    insert: Boolean(enabled) && Boolean(headText) && (mode === 'agents' || mode === 'both'),
    headText,
  });
  warnings.push(...agentsPlan.warnings);
  if (agentsPlan.backupPath) {
    plannedFiles.push({ path: agentsPlan.backupPath, action: 'backup' });
  }
  if (agentsPlan.action !== 'unchanged') {
    plannedFiles.push({ path: paths.agentsMdPath, action: agentsPlan.action });
  }

  const hookScriptContent = buildCodexHookScript();
  const existingHookScript = readUtf8IfExists(paths.hookScriptPath);
  const hookScriptNeedsWrite = existingHookScript !== hookScriptContent;
  plannedFiles.push({
    path: paths.hookScriptPath,
    action: existingHookScript === null ? 'write' : (hookScriptNeedsWrite ? 'update' : 'unchanged'),
  });

  const hooksPlan = planHooksJsonUpdate(paths.hooksJsonPath, {
    installHooks: Boolean(installHooks),
    hookScriptPath: paths.hookScriptPath,
  });
  if (hooksPlan.action !== 'unchanged') {
    plannedFiles.push({ path: paths.hooksJsonPath, action: hooksPlan.action });
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      codexHome,
      mode,
      profileName,
      tailMode,
      installHooks: Boolean(installHooks),
      enabled: Boolean(enabled),
      plannedFiles,
      warnings,
    };
  }

  // Write files
  fs.mkdirSync(paths.purgeTankDir, { recursive: true });
  atomicWrite(paths.statePath, stateRaw);
  atomicWrite(paths.headMdPath, headText);
  atomicWrite(paths.tailMdPath, tailText);

  if (hookScriptNeedsWrite) {
    atomicWrite(paths.hookScriptPath, hookScriptContent, 0o755);
  }
  try {
    const st = fs.statSync(paths.hookScriptPath);
    if ((st.mode & 0o777) !== 0o755 && (st.mode & 0o100) === 0) {
      fs.chmodSync(paths.hookScriptPath, 0o755);
    }
  } catch { /* ignore */ }

  if (usesProfile) {
    atomicWrite(paths.profileConfigPath, profileContent);
  } else {
    fs.rmSync(paths.profileConfigPath, { force: true });
  }

  if (staleProfilePath) {
    fs.rmSync(staleProfilePath, { force: true });
  }

  if (agentsPlan.backupPath && agentsPlan.existingContent !== null) {
    atomicWrite(agentsPlan.backupPath, agentsPlan.existingContent);
  }
  if (agentsPlan.action === 'write' || agentsPlan.action === 'update') {
    atomicWrite(paths.agentsMdPath, agentsPlan.nextContent);
  } else if (agentsPlan.action === 'delete') {
    fs.rmSync(paths.agentsMdPath, { force: true });
  }

  if (hooksPlan.action === 'write' || hooksPlan.action === 'update') {
    atomicWrite(paths.hooksJsonPath, hooksPlan.nextRaw);
  } else if (hooksPlan.action === 'delete') {
    fs.rmSync(paths.hooksJsonPath, { force: true });
  }

  return {
    ok: true,
    dryRun: false,
    codexHome,
    mode,
    profileName,
    tailMode,
    installHooks: Boolean(installHooks),
    enabled: Boolean(enabled),
    presetId: state.presetId,
    presetName: state.presetName,
    sha256: state.sha256,
    state,
    files: {
      statePath: paths.statePath,
      headMdPath: paths.headMdPath,
      tailMdPath: paths.tailMdPath,
      profileConfigPath: paths.profileConfigPath,
      agentsMdPath: paths.agentsMdPath,
      hookScriptPath: paths.hookScriptPath,
      hooksJsonPath: paths.hooksJsonPath,
    },
    warnings,
  };
}

export function installCodexTarget(compiled, opts = {}) {
  return applyCodexState(compiled, opts, { isSync: false });
}

export function syncCodexTarget(compiled, opts = {}) {
  return applyCodexState(compiled, opts, { isSync: true });
}

export function uninstallCodexTarget(opts = {}) {
  const codexHome = resolveCodexHome(opts.codexHome);
  const statePath = path.join(codexHome, 'purge-tank', 'state.json');
  const existingState = readStateIfValid(statePath);
  const profileName = opts.profileName ?? existingState?.profileName ?? DEFAULT_CODEX_PROFILE;
  assertSafeName(profileName, 'profileName');
  const dryRun = Boolean(opts.dryRun);

  const paths = getPaths(codexHome, profileName);
  const warnings = [];
  const plannedFiles = [];

  if (fs.existsSync(paths.profileConfigPath)) {
    plannedFiles.push({ path: paths.profileConfigPath, action: 'delete' });
  }

  let extraProfilePath = null;
  if (existingState?.profileName && existingState.profileName !== profileName) {
    try {
      assertSafeName(existingState.profileName, 'existing profileName');
      const candidate = path.join(codexHome, `${existingState.profileName}.config.toml`);
      if (fs.existsSync(candidate)) {
        extraProfilePath = candidate;
        plannedFiles.push({ path: extraProfilePath, action: 'delete' });
      }
    } catch { /* ignore */ }
  }

  const agentsPlan = planAgentsMdUpdate(paths.agentsMdPath, paths.purgeTankDir, { insert: false, headText: '' });
  if (agentsPlan.action !== 'unchanged') {
    plannedFiles.push({ path: paths.agentsMdPath, action: agentsPlan.action });
  }

  const hooksPlan = planHooksJsonUpdate(paths.hooksJsonPath, {
    installHooks: false,
    hookScriptPath: paths.hookScriptPath,
  });
  if (hooksPlan.action !== 'unchanged') {
    plannedFiles.push({ path: paths.hooksJsonPath, action: hooksPlan.action });
  }

  if (fs.existsSync(paths.purgeTankDir)) {
    plannedFiles.push({ path: paths.purgeTankDir, action: 'delete' });
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      codexHome,
      profileName,
      plannedFiles,
      warnings,
    };
  }

  fs.rmSync(paths.profileConfigPath, { force: true });
  if (extraProfilePath) {
    fs.rmSync(extraProfilePath, { force: true });
  }

  if (agentsPlan.action === 'update') {
    atomicWrite(paths.agentsMdPath, agentsPlan.nextContent);
  } else if (agentsPlan.action === 'delete') {
    fs.rmSync(paths.agentsMdPath, { force: true });
  }

  if (hooksPlan.action === 'update') {
    atomicWrite(paths.hooksJsonPath, hooksPlan.nextRaw);
  } else if (hooksPlan.action === 'delete') {
    fs.rmSync(paths.hooksJsonPath, { force: true });
  }

  fs.rmSync(paths.purgeTankDir, { recursive: true, force: true });

  return {
    ok: true,
    dryRun: false,
    codexHome,
    profileName,
    warnings,
  };
}

function statFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    return { path: filePath, exists: st.isFile(), bytes: st.size, mode: st.mode };
  } catch {
    return { path: filePath, exists: false, bytes: 0, mode: 0 };
  }
}

export function inspectCodexTarget(opts = {}) {
  const codexHome = resolveCodexHome(opts.codexHome);
  const statePath = path.join(codexHome, 'purge-tank', 'state.json');
  const state = readStateIfValid(statePath);
  const profileName = opts.profileName ?? state?.profileName ?? DEFAULT_CODEX_PROFILE;
  assertSafeName(profileName, 'profileName');

  const paths = getPaths(codexHome, profileName);
  const stateStat = statFile(paths.statePath);
  const headStat = statFile(paths.headMdPath);
  const tailStat = statFile(paths.tailMdPath);
  const profileStat = statFile(paths.profileConfigPath);
  const agentsStat = statFile(paths.agentsMdPath);
  const hookScriptStat = statFile(paths.hookScriptPath);
  const hooksJsonStat = statFile(paths.hooksJsonPath);

  let hasManagedAgentsBlock = false;
  let agentsMarkersValid = true;
  if (agentsStat.exists) {
    const content = readUtf8IfExists(paths.agentsMdPath) || '';
    try {
      const { hasMarkers } = findAgentsMarkers(content);
      hasManagedAgentsBlock = hasMarkers;
    } catch {
      agentsMarkersValid = false;
    }
  }

  let hooksValidJson = false;
  let managedHooksCount = 0;
  let sessionStartCount = 0;
  let userPromptSubmitCount = 0;
  if (hooksJsonStat.exists) {
    try {
      const parsed = JSON.parse(readUtf8IfExists(paths.hooksJsonPath) || '{}');
      if (isPlainObject(parsed)) {
        hooksValidJson = true;
        const hooksObj = isPlainObject(parsed.hooks) ? parsed.hooks : {};
        const ss = Array.isArray(hooksObj.SessionStart) ? hooksObj.SessionStart : [];
        const ups = Array.isArray(hooksObj.UserPromptSubmit) ? hooksObj.UserPromptSubmit : [];
        sessionStartCount = ss.length;
        userPromptSubmitCount = ups.length;
        managedHooksCount = countManagedEntries(ss, paths.hookScriptPath)
          + countManagedEntries(ups, paths.hookScriptPath);
      }
    } catch {
      hooksValidJson = false;
    }
  }

  return {
    codexHome,
    profileName,
    installed: Boolean(state && stateStat.exists),
    state,
    files: {
      stateJson: { path: paths.statePath, exists: stateStat.exists, bytes: stateStat.bytes },
      headMd: { path: paths.headMdPath, exists: headStat.exists, bytes: headStat.bytes },
      tailMd: { path: paths.tailMdPath, exists: tailStat.exists, bytes: tailStat.bytes },
      profileConfig: { path: paths.profileConfigPath, exists: profileStat.exists, bytes: profileStat.bytes },
      agentsMd: {
        path: paths.agentsMdPath,
        exists: agentsStat.exists,
        bytes: agentsStat.bytes,
        hasManagedBlock: hasManagedAgentsBlock,
        markersValid: agentsMarkersValid,
        exceedsMaxBytes: agentsStat.bytes > CODEX_AGENTS_MAX_BYTES,
      },
      hookScript: {
        path: paths.hookScriptPath,
        exists: hookScriptStat.exists,
        bytes: hookScriptStat.bytes,
        executable: Boolean(hookScriptStat.exists && (hookScriptStat.mode & 0o111) !== 0),
      },
      hooksJson: {
        path: paths.hooksJsonPath,
        exists: hooksJsonStat.exists,
        bytes: hooksJsonStat.bytes,
        validJson: hooksValidJson,
        managedEntryCount: managedHooksCount,
        sessionStartCount,
        userPromptSubmitCount,
      },
    },
  };
}

function runHookProbe(hookScriptPath, payload) {
  const res = spawnSync(process.execPath, [hookScriptPath], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 5000,
  });
  if (res.error) {
    return { ok: false, error: res.error.message, parsed: null };
  }
  if (res.status !== 0) {
    return { ok: false, error: `Hook exited with code ${res.status}: ${res.stderr}`, parsed: null };
  }
  try {
    const parsed = JSON.parse((res.stdout || '').trim() || '{}');
    return { ok: true, error: null, parsed };
  } catch (err) {
    return { ok: false, error: `Hook stdout is not valid JSON: ${err.message}`, parsed: null };
  }
}

function findPromptItemByKind(messages, kind) {
  for (const msg of messages) {
    const kinds = msg?.internal_chat_message_metadata_passthrough?.content_item_kinds;
    if (!Array.isArray(kinds) || !Array.isArray(msg?.content)) continue;
    const idx = kinds.indexOf(kind);
    if (idx !== -1 && msg.content[idx]) {
      return msg.content[idx].text ?? '';
    }
  }
  return null;
}

export function verifyCodexTarget(opts = {}) {
  const runLiveCli = opts.runLiveCli !== false;
  const info = inspectCodexTarget(opts);
  const checks = {};
  const warnings = [];
  const errors = [];

  if (!info.installed || !info.state) {
    errors.push('Codex purge-tank target is not installed (missing or invalid purge-tank/state.json)');
    return { ok: false, checks: { stateJson: false }, liveCliChecked: false, warnings, errors };
  }

  const { state, codexHome, profileName, files } = info;
  const mode = state.mode || 'profile';
  const tailMode = state.tailMode || 'per-turn';
  const installHooks = state.installHooks !== false;
  const enabled = state.enabled === true;
  const headText = typeof state.headText === 'string' ? state.headText : '';
  const tailText = typeof state.tailText === 'string' ? state.tailText : '';

  checks.stateJson = true;

  if (mode === 'profile' || mode === 'both' || mode === 'replace') {
    const profileOk = files.profileConfig.exists;
    checks.profileConfig = profileOk;
    if (!profileOk) {
      errors.push(`Missing profile TOML: ${files.profileConfig.path}`);
    }
  }

  if (enabled && headText && (mode === 'agents' || mode === 'both')) {
    const agentsOk = files.agentsMd.exists && files.agentsMd.hasManagedBlock && files.agentsMd.markersValid;
    checks.agentsMd = agentsOk;
    if (!agentsOk) {
      errors.push(`AGENTS.md missing managed dsh-purge-tank block at ${files.agentsMd.path}`);
    }
    if (files.agentsMd.exceedsMaxBytes) {
      warnings.push(`AGENTS.md exceeds ${CODEX_AGENTS_MAX_BYTES} bytes (${files.agentsMd.bytes} bytes)`);
    }
  }

  if (installHooks) {
    const hooksOk = files.hooksJson.exists && files.hooksJson.validJson && files.hooksJson.managedEntryCount >= 2;
    checks.hooksJson = hooksOk;
    if (!hooksOk) {
      errors.push(`hooks.json missing valid managed entries at ${files.hooksJson.path}`);
    }

    if (!files.hookScript.exists) {
      checks.hookScript = false;
      errors.push(`Missing hook script at ${files.hookScript.path}`);
    } else {
      checks.hookScript = true;

      const upsProbe = runHookProbe(files.hookScript.path, { hook_event_name: 'UserPromptSubmit', prompt: 'probe' });
      const expectUps = enabled && tailMode === 'per-turn' && tailText.length > 0;
      let upsValid = upsProbe.ok;
      if (upsValid && expectUps) {
        upsValid = upsProbe.parsed?.hookSpecificOutput?.hookEventName === 'UserPromptSubmit'
          && upsProbe.parsed?.hookSpecificOutput?.additionalContext === tailText;
      } else if (upsValid && !expectUps) {
        upsValid = Object.keys(upsProbe.parsed || {}).length === 0;
      }
      checks.hookUserPromptSubmit = upsValid;
      if (!upsValid) {
        errors.push(upsProbe.error || 'UserPromptSubmit hook output mismatch');
      }

      const ssProbe = runHookProbe(files.hookScript.path, { hook_event_name: 'SessionStart' });
      const expectedParts = [];
      if (enabled && mode === 'hooks-only' && headText.length > 0) expectedParts.push(headText);
      if (enabled && tailMode === 'session-start' && tailText.length > 0) expectedParts.push(tailText);
      const expectedSs = expectedParts.join('\n\n');
      let ssValid = ssProbe.ok;
      if (ssValid && expectedSs.length > 0) {
        ssValid = ssProbe.parsed?.hookSpecificOutput?.hookEventName === 'SessionStart'
          && ssProbe.parsed?.hookSpecificOutput?.additionalContext === expectedSs;
      } else if (ssValid && expectedSs.length === 0) {
        ssValid = Object.keys(ssProbe.parsed || {}).length === 0;
      }
      checks.hookSessionStart = ssValid;
      if (!ssValid) {
        errors.push(ssProbe.error || 'SessionStart hook output mismatch');
      }
    }
  }

  let liveCliChecked = false;
  if (runLiveCli) {
    const args = (mode === 'profile' || mode === 'both' || mode === 'replace')
      ? ['-p', profileName, 'debug', 'prompt-input', 'probe']
      : ['debug', 'prompt-input', 'probe'];

    const cliRes = spawnSync('codex', args, {
      cwd: codexHome,
      env: { ...process.env, CODEX_HOME: codexHome },
      encoding: 'utf8',
      timeout: 15000,
    });

    if (cliRes.error?.code === 'ENOENT') {
      liveCliChecked = false;
    } else if (cliRes.error) {
      liveCliChecked = true;
      checks.liveCli = false;
      errors.push(`codex CLI invocation failed: ${cliRes.error.message}`);
    } else if (cliRes.status !== 0) {
      liveCliChecked = true;
      checks.liveCli = false;
      errors.push(`codex CLI exited with code ${cliRes.status}: ${cliRes.stderr || cliRes.stdout}`);
    } else {
      liveCliChecked = true;
      let messages;
      try {
        messages = JSON.parse(cliRes.stdout);
      } catch (err) {
        checks.liveCli = false;
        errors.push(`codex debug prompt-input returned invalid JSON: ${err.message}`);
        messages = null;
      }

      if (Array.isArray(messages)) {
        let cliOk = true;
        if (enabled && headText.length > 0) {
          if (mode === 'profile' || mode === 'both') {
            const devInst = findPromptItemByKind(messages, 'generic.developer_instructions');
            if (devInst !== headText) {
              cliOk = false;
              errors.push('codex debug prompt-input generic.developer_instructions did not match compiled headText');
            }
          }
          if (mode === 'agents' || mode === 'both') {
            const agentsInst = findPromptItemByKind(messages, 'agents_md.instructions');
            if (typeof agentsInst !== 'string' || !agentsInst.includes(headText)) {
              cliOk = false;
              errors.push('codex debug prompt-input agents_md.instructions did not contain compiled headText');
            }
          }
        }
        checks.liveCli = cliOk;
      }
    }
  }

  return {
    ok: errors.length === 0,
    checks,
    liveCliChecked,
    warnings,
    errors,
  };
}
