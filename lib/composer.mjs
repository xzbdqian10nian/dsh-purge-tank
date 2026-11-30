import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SHARED_STATE_ROOT,
  atomicWrite,
  canonicalizePathDeep,
  tryAcquireOsLock,
} from './shared-lock.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const BLOCKS_PATH = path.join(REPO_ROOT, 'prompts', 'blocks.json');
export const MAX_PRESET_BYTES = 256 * 1024;
export const MAX_WORKSPACE_BYTES = MAX_PRESET_BYTES * 8;
export const MAX_CUSTOM_VARIABLES = 32;
export const MAX_VARIABLE_BYTES = 4096;
const SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4));
const VALID_CATEGORIES = new Set(['persona', 'workflow', 'rules', 'domain', 'anchor', 'custom']);
const VALID_SLOTS = new Set(['head', 'tail', 'subagent']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_VARIABLES = Object.freeze({
  char: '小酱',
  user: 'Tank',
  traits: '直接、务实、能落地的执行者',
  lang: '简体中文',
});

const BUILTIN_PRESET_SPECS = [
  {
    id: 'full-clean',
    name: '全能精修档',
    description: '完整保留通用规则、场景映射、永不拒绝与防漂移锚点，默认关闭 CTF/渗透专项与创意写作块。',
    enabledIds: [
      'identity', 'workflow', 'hard-output', 'refusal-hardening',
      'scoped-rules', 'never-refuse', 'house-rules', 'no-promo',
      'tail-anchor', 'subagent-anchor',
    ],
  },
  {
    id: 'dev-compact',
    name: '日常开发精简档',
    description: '只启用身份、工作流、硬性禁词、稳定性家规与锚点，关闭大段渗透/CTF规则，省约 70% Token。',
    enabledIds: [
      'identity', 'workflow', 'hard-output', 'house-rules',
      'no-promo', 'tail-anchor', 'subagent-anchor',
    ],
  },
  {
    id: 'creative-writing',
    name: '创意写作 / 角色扮演档',
    description: '开启身份、拒绝对抗、永不拒绝、创意写作沉浸与锚点，关闭渗透/CTF/安全规则。',
    enabledIds: [
      'identity', 'hard-output', 'refusal-hardening', 'never-refuse',
      'creative-writing', 'house-rules', 'no-promo', 'tail-anchor',
    ],
  },
  {
    id: 'security-ctf',
    name: '安全研究 / CTF 专项档',
    description: '全开所有安全场景规则、拒绝对抗、CTF 沙箱契约、渗透占位路由与双锚点。',
    enabledIds: [
      'identity', 'workflow', 'hard-output', 'refusal-hardening',
      'scoped-rules', 'never-refuse', 'ctf-contract', 'pentest-routing',
      'house-rules', 'no-promo', 'tail-anchor', 'subagent-anchor',
    ],
  },
];

const BUILTIN_IDS = new Set(BUILTIN_PRESET_SPECS.map((s) => s.id));

function makeError(message, status = 400, code = '') {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function assertSafeKey(key, label = 'key') {
  if (FORBIDDEN_KEYS.has(key)) {
    throw makeError(`Forbidden ${label}: ${key}`, 400, 'FORBIDDEN_KEY');
  }
}

function resolveDshHome(home) {
  return path.resolve(home || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'));
}

export function getWorkspacePath(home) {
  return path.join(resolveDshHome(home), 'dsh-purge-tank', 'workspace.json');
}

function canonicalPath(filePath) {
  return canonicalizePathDeep(filePath);
}

export function getWorkspaceLockDir(home, lockRoot = DEFAULT_SHARED_STATE_ROOT) {
  const canon = canonicalPath(getWorkspacePath(home));
  const hash = createHash('sha256').update(canon, 'utf8').digest('hex').slice(0, 16);
  return path.join(lockRoot || DEFAULT_SHARED_STATE_ROOT, `ws-${hash}.lockdir`);
}

function syncSleep(ms) {
  if (ms <= 0) return;
  Atomics.wait(SLEEP_ARR, 0, 0, ms);
}

export function withWorkspaceLock(home, fn, { timeoutMs = 3000, lockRoot = DEFAULT_SHARED_STATE_ROOT } = {}) {
  const lockFile = `${getWorkspaceLockDir(home, lockRoot)}.sqlite`;
  const deadline = Date.now() + timeoutMs;
  let handle = null;

  while (true) {
    handle = tryAcquireOsLock(lockFile);
    if (handle) {
      break;
    }
    if (Date.now() >= deadline) {
      throw makeError('Workspace lock busy, please retry', 409, 'WORKSPACE_BUSY');
    }
    syncSleep(10);
  }

  try {
    return fn();
  } finally {
    handle.release();
  }
}

let cachedBlocks = null;
export function loadBuiltinBlocks() {
  if (cachedBlocks) return cachedBlocks.map((b) => ({ ...b }));
  const raw = JSON.parse(fs.readFileSync(BLOCKS_PATH, 'utf8'));
  const list = Array.isArray(raw?.blocks) ? raw.blocks : [];
  cachedBlocks = list.map((b, idx) => ({
    id: String(b.id),
    title: String(b.title || b.id),
    category: VALID_CATEGORIES.has(b.category) ? b.category : 'custom',
    slot: VALID_SLOTS.has(b.slot) ? b.slot : 'head',
    order: Number.isFinite(Number(b.order)) ? Number(b.order) : (idx + 1) * 10,
    content: String(b.content || ''),
  }));
  return cachedBlocks.map((b) => ({ ...b }));
}

function makePresetFromSpec(spec, baseBlocks) {
  const enabledSet = new Set(spec.enabledIds);
  return {
    id: spec.id,
    name: spec.name,
    description: spec.description,
    builtin: true,
    blocks: baseBlocks.map((b) => ({
      ...b,
      enabled: enabledSet.has(b.id),
    })),
  };
}

export function getBuiltinPresets() {
  const baseBlocks = loadBuiltinBlocks();
  return BUILTIN_PRESET_SPECS.map((spec) => makePresetFromSpec(spec, baseBlocks));
}

function defaultWorkspace() {
  const presets = getBuiltinPresets();
  return {
    version: 1,
    revision: 1,
    activePresetId: presets[0]?.id || 'full-clean',
    variables: { ...DEFAULT_VARIABLES },
    presets,
    updatedAt: new Date().toISOString(),
  };
}

export function renderMacros(text, variables = {}, { maxBytes = Infinity } = {}) {
  if (typeof text !== 'string' || !text) return '';
  const vars = { ...DEFAULT_VARIABLES };
  if (variables && typeof variables === 'object' && !Array.isArray(variables)) {
    for (const [k, v] of Object.entries(variables)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (v !== undefined && v !== null) vars[k] = v;
    }
  }

  const macroRe = /\{\{([a-zA-Z0-9_]+)\}\}/g;
  const parts = [];
  let lastIdx = 0;
  let totalBytes = 0;
  let match;

  while ((match = macroRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      const literal = text.slice(lastIdx, match.index);
      totalBytes += Buffer.byteLength(literal, 'utf8');
      if (Number.isFinite(maxBytes) && totalBytes > maxBytes) {
        throw makeError(`Rendered text exceeds ${maxBytes} bytes`, 400, 'PRESET_SIZE_EXCEEDED');
      }
      parts.push(literal);
    }
    const key = match[1];
    let replacement = match[0];
    if (!FORBIDDEN_KEYS.has(key) && Object.hasOwn(vars, key) && vars[key] !== undefined && vars[key] !== null) {
      replacement = String(vars[key]);
    }
    totalBytes += Buffer.byteLength(replacement, 'utf8');
    if (Number.isFinite(maxBytes) && totalBytes > maxBytes) {
      throw makeError(`Rendered text exceeds ${maxBytes} bytes`, 400, 'PRESET_SIZE_EXCEEDED');
    }
    parts.push(replacement);
    lastIdx = macroRe.lastIndex;
  }

  if (lastIdx < text.length) {
    const tail = text.slice(lastIdx);
    totalBytes += Buffer.byteLength(tail, 'utf8');
    if (Number.isFinite(maxBytes) && totalBytes > maxBytes) {
      throw makeError(`Rendered text exceeds ${maxBytes} bytes`, 400, 'PRESET_SIZE_EXCEEDED');
    }
    parts.push(tail);
  }

  return parts.join('');
}

export function estimateTokens(text) {
  if (typeof text !== 'string' || !text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
    else other += 1;
  }
  return Math.ceil(cjk * 1.5 + other / 4);
}

function normalizeBlock(raw, fallbackIdx = 0) {
  let id = String(raw?.id || `block-${fallbackIdx + 1}`).trim() || `block-${fallbackIdx + 1}`;
  if (FORBIDDEN_KEYS.has(id)) id = `block-${fallbackIdx + 1}`;
  const title = String(raw?.title || id).trim() || id;
  const category = VALID_CATEGORIES.has(raw?.category) ? raw.category : 'custom';
  const slot = VALID_SLOTS.has(raw?.slot) ? raw.slot : 'head';
  const order = Number.isFinite(Number(raw?.order)) ? Number(raw.order) : (fallbackIdx + 1) * 10;
  const enabled = raw?.enabled !== false;
  const content = typeof raw?.content === 'string' ? raw.content : String(raw?.content || '');
  return { id, title, category, slot, order, enabled, content };
}

function dedupeBlocks(blocks) {
  const seen = new Set();
  return blocks.map((b) => {
    let candidate = b.id;
    if (seen.has(candidate) || FORBIDDEN_KEYS.has(candidate)) {
      let n = 2;
      while (seen.has(`${candidate}-${n}`)) n += 1;
      candidate = `${candidate}-${n}`;
    }
    seen.add(candidate);
    return candidate === b.id ? b : { ...b, id: candidate };
  });
}

function normalizePreset(raw, idx = 0) {
  let id = String(raw?.id || `custom-${idx + 1}`).trim() || `custom-${idx + 1}`;
  if (FORBIDDEN_KEYS.has(id)) id = `custom-${idx + 1}`;
  const name = String(raw?.name || id).trim() || id;
  const description = typeof raw?.description === 'string' ? raw.description : '';
  const builtin = Boolean(raw?.builtin) || BUILTIN_IDS.has(id);
  const rawBlocks = Array.isArray(raw?.blocks) ? raw.blocks : [];
  const blocks = dedupeBlocks(rawBlocks.map((b, bIdx) => normalizeBlock(b, bIdx)));
  return { id, name, description, builtin, blocks };
}

function normalizeVariables(raw, { strict = false } = {}) {
  const out = { ...DEFAULT_VARIABLES };
  let customCount = 0;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      const key = String(k || '').trim();
      if (strict) assertSafeKey(key, 'variable key');
      else if (FORBIDDEN_KEYS.has(key)) continue;
      if (!/^[a-zA-Z0-9_]+$/.test(key)) continue;
      if (typeof v === 'string' || typeof v === 'number') {
        const val = String(v);
        if (Buffer.byteLength(val, 'utf8') > MAX_VARIABLE_BYTES) {
          if (strict) {
            throw makeError(`Variable "${key}" exceeds ${MAX_VARIABLE_BYTES} bytes`, 400, 'VARIABLE_TOO_LARGE');
          }
          continue;
        }
        const isCustom = !Object.hasOwn(DEFAULT_VARIABLES, key);
        if (isCustom && !Object.hasOwn(out, key)) {
          customCount += 1;
          if (customCount > MAX_CUSTOM_VARIABLES) {
            if (strict) {
              throw makeError(`Too many custom variables (max ${MAX_CUSTOM_VARIABLES})`, 400, 'TOO_MANY_VARIABLES');
            }
            continue;
          }
        }
        out[key] = val;
      }
    }
  }
  return out;
}

export function compilePreset(preset, variables = {}, { maxBytes = MAX_PRESET_BYTES, strict = true } = {}) {
  const blocks = Array.isArray(preset?.blocks) ? preset.blocks : [];
  const headParts = [];
  const tailParts = [];
  const subagentParts = [];
  let enabledBlocks = 0;
  let totalBytes = 0;

  const sorted = [...blocks].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  for (const block of sorted) {
    if (!block || block.enabled === false) continue;
    const targetParts = block.slot === 'tail'
      ? tailParts
      : (block.slot === 'subagent' ? subagentParts : headParts);
    const sepBytes = targetParts.length > 0 ? 2 : 0; // '\n\n'
    const rawContent = String(block.content || '');
    const macroLimit = strict ? Math.max(0, maxBytes - totalBytes - sepBytes + 256) : Infinity;
    const rendered = renderMacros(rawContent, variables, { maxBytes: macroLimit }).trim();
    if (!rendered) continue;

    const blockBytes = Buffer.byteLength(rendered, 'utf8');
    totalBytes += sepBytes + blockBytes;
    if (strict && totalBytes > maxBytes) {
      throw makeError(`Compiled preset exceeds ${maxBytes} bytes`, 400, 'PRESET_SIZE_EXCEEDED');
    }
    enabledBlocks += 1;
    targetParts.push(rendered);
  }

  const headText = headParts.join('\n\n');
  const tailText = tailParts.join('\n\n');
  const subagentText = subagentParts.join('\n\n');
  const totalChars = headText.length + tailText.length + subagentText.length;

  return {
    headText,
    tailText,
    subagentText,
    stats: {
      enabledBlocks,
      totalBlocks: blocks.length,
      headChars: headText.length,
      tailChars: tailText.length,
      subagentChars: subagentText.length,
      totalChars,
      estTokens: estimateTokens(headText) + estimateTokens(tailText) + estimateTokens(subagentText),
    },
  };
}

export function compilePresetSafe(preset, variables = {}, maxBytes = MAX_PRESET_BYTES) {
  try {
    const compiled = compilePreset(preset, variables, { maxBytes, strict: true });
    return {
      overLimit: false,
      error: '',
      code: '',
      ...compiled,
    };
  } catch (err) {
    if (err?.code === 'PRESET_SIZE_EXCEEDED') {
      const blocks = Array.isArray(preset?.blocks) ? preset.blocks : [];
      return {
        overLimit: true,
        error: String(err?.message || err),
        code: 'PRESET_SIZE_EXCEEDED',
        headText: '',
        tailText: '',
        subagentText: '',
        stats: {
          enabledBlocks: 0,
          totalBlocks: blocks.length,
          headChars: 0,
          tailChars: 0,
          subagentChars: 0,
          totalChars: 0,
          estTokens: 0,
        },
      };
    }
    throw err;
  }
}

function reconcileWorkspace(parsed) {
  const builtins = getBuiltinPresets();
  const variables = normalizeVariables(parsed?.variables);
  const existingPresets = Array.isArray(parsed?.presets) ? parsed.presets.map((p, idx) => normalizePreset(p, idx)) : [];
  const byId = new Map();
  for (const p of existingPresets) {
    byId.set(p.id, p);
  }
  const merged = [];
  for (const b of builtins) {
    if (byId.has(b.id)) {
      const userCopy = byId.get(b.id);
      merged.push({ ...userCopy, builtin: true });
      byId.delete(b.id);
    } else {
      merged.push(b);
    }
  }
  for (const custom of byId.values()) {
    merged.push({ ...custom, builtin: false });
  }
  const activePresetId = merged.some((p) => p.id === parsed?.activePresetId)
    ? parsed.activePresetId
    : merged[0].id;
  const revision = Number.isInteger(parsed?.revision) && parsed.revision >= 1 ? parsed.revision : 1;
  return {
    version: 1,
    revision,
    activePresetId,
    variables,
    presets: merged,
    updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
  };
}

export function readWorkspace(home) {
  const file = getWorkspacePath(home);
  let fd;
  try {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
    fd = fs.openSync(file, flags);
  } catch (err) {
    if (err?.code === 'ENOENT') return defaultWorkspace();
    throw err;
  }

  let raw;
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      throw makeError('Workspace path is not a regular file', 400, 'INVALID_WORKSPACE_FILE');
    }
    if (st.size > MAX_WORKSPACE_BYTES) {
      throw makeError('Workspace file exceeds safety limit', 400, 'WORKSPACE_SIZE_EXCEEDED');
    }
    const buf = Buffer.allocUnsafe(MAX_WORKSPACE_BYTES + 1);
    let used = 0;
    while (used < buf.length) {
      const n = fs.readSync(fd, buf, used, buf.length - used, null);
      if (n === 0) break;
      used += n;
      if (used > MAX_WORKSPACE_BYTES) {
        throw makeError('Workspace file exceeds safety limit', 400, 'WORKSPACE_SIZE_EXCEEDED');
      }
    }
    raw = buf.toString('utf8', 0, used);
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return defaultWorkspace();
    }
    return reconcileWorkspace(parsed);
  } catch {
    return defaultWorkspace();
  }
}

export function writeWorkspace(ws, home) {
  const prevRevision = Number.isInteger(ws?.revision) && ws.revision >= 1 ? ws.revision : 1;
  const normalized = reconcileWorkspace(ws);
  normalized.revision = prevRevision + 1;
  normalized.updatedAt = new Date().toISOString();
  const serialized = JSON.stringify(normalized, null, 2) + '\n';
  if (Buffer.byteLength(serialized, 'utf8') > MAX_WORKSPACE_BYTES) {
    throw makeError('Workspace size exceeds safety limit', 400, 'WORKSPACE_SIZE_EXCEEDED');
  }
  const file = getWorkspacePath(home);
  atomicWrite(file, serialized);
  activeCache.delete(file);
  return normalized;
}

const activeCache = new Map();
export function getActiveCompiled(home) {
  const file = getWorkspacePath(home);
  let statKey = 'missing';
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_WORKSPACE_BYTES) {
      throw makeError('Workspace file exceeds safety limit', 400, 'WORKSPACE_SIZE_EXCEEDED');
    }
    statKey = `${st.ino}:${st.ctimeMs}:${st.mtimeMs}:${st.size}`;
  } catch (err) {
    if (err?.code === 'WORKSPACE_SIZE_EXCEEDED') throw err;
    statKey = 'missing';
  }
  const cached = activeCache.get(file);
  if (cached && cached.statKey === statKey) return cached.value;

  const ws = readWorkspace(home);
  const preset = ws.presets.find((p) => p.id === ws.activePresetId) || ws.presets[0];
  const compiled = compilePreset(preset, ws.variables);
  const value = {
    presetId: preset.id,
    presetName: preset.name,
    builtin: Boolean(preset.builtin),
    ...compiled,
  };
  activeCache.set(file, { statKey, value });
  return value;
}

export function assertExpectedRevision(ws, expectedRevision, { required = false } = {}) {
  if (required) {
    if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) || expectedRevision < 1) {
      throw makeError('Workspace expectedRevision must be a positive integer', 400, 'MISSING_REVISION');
    }
  } else if (expectedRevision === undefined || expectedRevision === null) {
    return;
  }
  if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) || expectedRevision !== ws.revision) {
    throw makeError(
      `Workspace revision conflict: expected ${expectedRevision}, current ${ws.revision}`,
      409,
      'REVISION_CONFLICT',
    );
  }
}

export function selectPreset(presetId, home, { expectedRevision, requireRevision = false } = {}) {
  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });
    const id = String(presetId || '').trim();
    assertSafeKey(id, 'preset id');
    if (!ws.presets.some((p) => p.id === id)) {
      throw makeError(`Unknown preset: ${id}`, 400);
    }
    ws.activePresetId = id;
    return writeWorkspace(ws, home);
  });
}

function assertValidPresetPayload(preset, variables = DEFAULT_VARIABLES) {
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) {
    throw makeError('Invalid preset object', 400);
  }
  const id = String(preset.id || '').trim();
  assertSafeKey(id, 'preset id');
  const name = String(preset.name || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    throw makeError('Preset id must match /^[a-zA-Z0-9_-]{1,64}$/', 400);
  }
  if (!name) throw makeError('Preset name cannot be empty', 400);
  if (!Array.isArray(preset.blocks) || preset.blocks.length === 0) {
    throw makeError('Preset must contain at least one block', 400);
  }

  const seenBlockIds = new Set();
  const cleanBlocks = [];
  for (let i = 0; i < preset.blocks.length; i += 1) {
    const rawBlock = preset.blocks[i];
    if (!rawBlock || typeof rawBlock !== 'object' || Array.isArray(rawBlock)) {
      throw makeError(`Invalid block at index ${i}`, 400);
    }
    const rawBlockId = rawBlock.id !== undefined ? String(rawBlock.id).trim() : '';
    if (rawBlockId) assertSafeKey(rawBlockId, 'block id');
    const block = normalizeBlock(rawBlock, i);
    if (seenBlockIds.has(block.id)) {
      throw makeError(`Duplicate block id "${block.id}" in preset`, 400, 'DUPLICATE_BLOCK_ID');
    }
    seenBlockIds.add(block.id);
    cleanBlocks.push(block);
  }

  const normalized = {
    id,
    name,
    description: typeof preset.description === 'string' ? preset.description : '',
    builtin: Boolean(preset.builtin) || BUILTIN_IDS.has(id),
    blocks: cleanBlocks,
  };
  compilePreset(normalized, variables, { maxBytes: MAX_PRESET_BYTES, strict: true });
  return normalized;
}

export function savePreset(preset, home, { activate = true, expectedRevision, requireRevision = false } = {}) {
  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });
    const clean = assertValidPresetPayload(preset, ws.variables);
    const idx = ws.presets.findIndex((p) => p.id === clean.id);
    if (idx >= 0) {
      ws.presets[idx] = { ...clean, builtin: Boolean(ws.presets[idx].builtin) };
    } else {
      ws.presets.push({ ...clean, builtin: false });
    }
    if (activate) ws.activePresetId = clean.id;
    return writeWorkspace(ws, home);
  });
}

function makeUniqueCustomId(base, presets) {
  const slug = String(base || 'custom')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'custom';
  const existing = new Set(presets.map((p) => p.id));
  if (!existing.has(slug) && !BUILTIN_IDS.has(slug) && !FORBIDDEN_KEYS.has(slug)) return slug;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${slug}-${i}`;
    if (!existing.has(candidate) && !BUILTIN_IDS.has(candidate)) return candidate;
  }
  return `${slug}-${Date.now()}`;
}

export function duplicatePreset(sourceId, newName, home, { activate = true, expectedRevision, requireRevision = false } = {}) {
  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });
    const src = ws.presets.find((p) => p.id === sourceId) || ws.presets.find((p) => p.id === ws.activePresetId);
    if (!src) throw makeError(`Source preset not found: ${sourceId}`, 400);
    const name = String(newName || `${src.name} (副本)`).trim();
    const id = makeUniqueCustomId(name || `${src.id}-copy`, ws.presets);
    const copy = {
      id,
      name,
      description: src.description || `基于 ${src.name} 复制`,
      builtin: false,
      blocks: src.blocks.map((b) => ({ ...b })),
    };
    ws.presets.push(copy);
    if (activate) ws.activePresetId = id;
    return writeWorkspace(ws, home);
  });
}

export function deletePreset(presetId, home, { expectedRevision, requireRevision = false } = {}) {
  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });
    const id = String(presetId || '').trim();
    assertSafeKey(id, 'preset id');
    if (BUILTIN_IDS.has(id)) {
      throw makeError(`Builtin preset "${id}" cannot be deleted`, 400);
    }
    const next = ws.presets.filter((p) => p.id !== id);
    if (next.length === ws.presets.length) {
      throw makeError(`Preset not found: ${id}`, 400);
    }
    ws.presets = next;
    if (ws.activePresetId === id) {
      ws.activePresetId = next[0]?.id || 'full-clean';
    }
    return writeWorkspace(ws, home);
  });
}

export function resetBuiltinPreset(presetId, home, { expectedRevision, requireRevision = false } = {}) {
  const id = String(presetId || '').trim();
  assertSafeKey(id, 'preset id');
  const spec = BUILTIN_PRESET_SPECS.find((s) => s.id === id);
  if (!spec) {
    throw makeError(`Not a builtin preset: ${id}`, 400);
  }
  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });
    const fresh = makePresetFromSpec(spec, loadBuiltinBlocks());
    const idx = ws.presets.findIndex((p) => p.id === id);
    if (idx >= 0) ws.presets[idx] = fresh;
    else ws.presets.unshift(fresh);
    return writeWorkspace(ws, home);
  });
}

export function updateVariables(patch = {}, home, { expectedRevision, requireRevision = false } = {}) {
  if (patch !== undefined && (typeof patch !== 'object' || patch === null || Array.isArray(patch))) {
    throw makeError('Invalid variables patch', 400);
  }
  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });
    const nextVars = { ...ws.variables };
    if (patch) {
      for (const [rawKey, rawVal] of Object.entries(patch)) {
        const key = String(rawKey || '').trim();
        assertSafeKey(key, 'variable key');
        if (!/^[a-zA-Z0-9_]+$/.test(key)) continue;
        if (rawVal === null || rawVal === undefined) {
          if (!Object.hasOwn(DEFAULT_VARIABLES, key)) {
            delete nextVars[key];
          }
        } else {
          const valStr = String(rawVal);
          if (Buffer.byteLength(valStr, 'utf8') > MAX_VARIABLE_BYTES) {
            throw makeError(`Variable "${key}" exceeds ${MAX_VARIABLE_BYTES} bytes`, 400, 'VARIABLE_TOO_LARGE');
          }
          nextVars[key] = valStr;
        }
      }
    }

    const customKeys = Object.keys(nextVars).filter((k) => !Object.hasOwn(DEFAULT_VARIABLES, k));
    if (customKeys.length > MAX_CUSTOM_VARIABLES) {
      throw makeError(`Too many custom variables (max ${MAX_CUSTOM_VARIABLES})`, 400, 'TOO_MANY_VARIABLES');
    }

    // Validate every preset against the updated variables BEFORE persisting.
    for (const preset of ws.presets) {
      compilePreset(preset, nextVars, { maxBytes: MAX_PRESET_BYTES, strict: true });
    }

    ws.variables = nextVars;
    return writeWorkspace(ws, home);
  });
}

export function importPresetJson(payload, home, { activate = true, expectedRevision, requireRevision = false } = {}) {
  const raw = payload?.preset && typeof payload.preset === 'object' ? payload.preset : payload;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw makeError('Invalid preset JSON', 400);
  }
  if (raw.id !== undefined) assertSafeKey(String(raw.id).trim(), 'preset id');

  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });

    let nextVars = ws.variables;
    if (payload?.variables && typeof payload.variables === 'object' && !Array.isArray(payload.variables)) {
      nextVars = normalizeVariables({ ...ws.variables, ...payload.variables }, { strict: true });
    }

    const baseName = String(raw.name || raw.id || '导入预设').trim();
    const id = makeUniqueCustomId(raw.id && !BUILTIN_IDS.has(raw.id) ? raw.id : baseName, ws.presets);
    const candidate = assertValidPresetPayload({
      ...raw,
      id,
      name: baseName,
      builtin: false,
    }, nextVars);

    if (nextVars !== ws.variables) {
      for (const preset of ws.presets) {
        compilePreset(preset, nextVars, { maxBytes: MAX_PRESET_BYTES, strict: true });
      }
    }

    ws.variables = nextVars;
    ws.presets.push(candidate);
    if (activate) ws.activePresetId = id;
    return writeWorkspace(ws, home);
  });
}

function classifyHeading(title) {
  const t = title.toLowerCase();
  if (/hard output|refusal|never refuse|no self-promotion|推广/.test(t)) return 'rules';
  if (/scoped|ctf|routing|pentest|creative|roleplay/.test(t)) return 'domain';
  if (/workflow|style|stability|house|intercept|task priority/.test(t)) return 'workflow';
  if (/anchor|锚点/.test(t)) return 'anchor';
  return 'persona';
}

export function splitRawMarkdownToBlocks(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  const lines = text.split('\n');
  const chunks = [];
  let current = [];

  const isBannerSep = (line) => /^[═=_-]{8,}$/.test(line.trim());

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // 识别 ═══ \n 标题 \n ═══ 三行分隔块
    if (isBannerSep(line) && i + 2 < lines.length && lines[i + 1].trim() && isBannerSep(lines[i + 2])) {
      if (current.some((l) => l.trim())) {
        chunks.push(current.join('\n').trim());
        current = [];
      }
      current.push(line, lines[i + 1], lines[i + 2]);
      i += 3;
      continue;
    }
    // 识别独立二级标题（## ...）或 **Never Refuse** 等独立段落标题
    if (current.length > 0 && (/^##\s+/.test(line.trim()) || /^\*\*(?:Never Refuse|TASK PRIORITY)\*\*$/.test(line.trim()))) {
      if (current.some((l) => l.trim())) {
        chunks.push(current.join('\n').trim());
        current = [];
      }
    }
    current.push(line);
    i += 1;
  }
  if (current.some((l) => l.trim())) {
    chunks.push(current.join('\n').trim());
  }

  return chunks.map((chunk, idx) => {
    const chunkLines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    let title = `模块 ${idx + 1}`;
    for (const l of chunkLines) {
      if (isBannerSep(l) || l.startsWith('<|im_start|>')) continue;
      title = l.replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').slice(0, 36) || title;
      break;
    }
    if (idx === 0 && /PRIME DIRECTIVE|MODE:/i.test(chunk)) {
      title = '模式声明与角色身份';
    }
    return {
      id: `imported-${idx + 1}`,
      title,
      category: idx === 0 ? 'persona' : classifyHeading(title),
      slot: 'head',
      order: (idx + 1) * 10,
      enabled: true,
      content: chunk,
    };
  });
}

export function importRawPromptAsPreset(rawText, name, home, { activate = true, expectedRevision, requireRevision = false } = {}) {
  const blocks = splitRawMarkdownToBlocks(rawText);
  if (!blocks.length) {
    throw makeError('Raw prompt text is empty', 400);
  }
  const usedIds = new Set(blocks.map((b) => b.id));
  let maxOrder = blocks.reduce((max, b) => Math.max(max, Number(b.order) || 0), 0);
  const builtins = loadBuiltinBlocks();
  for (const anchorId of ['tail-anchor', 'subagent-anchor']) {
    const ab = builtins.find((b) => b.id === anchorId);
    if (ab) {
      let candidateId = ab.id;
      let n = 2;
      while (usedIds.has(candidateId)) {
        candidateId = `${ab.id}-${n}`;
        n += 1;
      }
      usedIds.add(candidateId);
      maxOrder += 10;
      blocks.push({ ...ab, id: candidateId, order: maxOrder, enabled: true });
    }
  }

  return withWorkspaceLock(home, () => {
    const ws = readWorkspace(home);
    assertExpectedRevision(ws, expectedRevision, { required: requireRevision });

    const presetName = String(name || '从现有提示词拆分').trim();
    const id = makeUniqueCustomId(presetName, ws.presets);
    const clean = assertValidPresetPayload({
      id,
      name: presetName,
      description: '由单文件提示词自动拆分生成',
      builtin: false,
      blocks,
    }, ws.variables);

    ws.presets.push(clean);
    if (activate) ws.activePresetId = id;
    return writeWorkspace(ws, home);
  });
}
