import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compilePreset, readWorkspace } from '../composer.mjs';
import {
  DEFAULT_SHARED_STATE_ROOT,
  atomicWrite,
  canonicalizePathDeep,
  tryAcquireOsLock,
} from '../shared-lock.mjs';

const SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4));
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_REGISTRY_BYTES = 1024 * 1024;
const DEFAULT_LOCK_TIMEOUT_MS = 3000;

export const DEFAULT_TARGETS_STATE = Object.freeze({
  version: 1,
  targets: Object.freeze({
    codex: Object.freeze({
      installed: false,
      enabled: true,
      presetId: null,
      mode: 'profile',
      profileName: 'purge-tank',
      installHooks: true,
      tailMode: 'per-turn',
      codexHome: null,
      lastSyncedAt: null,
      lastSyncedPresetId: null,
      lastSyncedSha256: null,
    }),
    agy: Object.freeze({
      installed: false,
      enabled: true,
      presetId: null,
      pluginName: 'purge-tank',
      installHooks: true,
      tailMode: 'per-turn',
      agyConfigDir: null,
      lastSyncedAt: null,
      lastSyncedPresetId: null,
      lastSyncedSha256: null,
    }),
  }),
});

function makeError(message, status = 400, code = '') {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeJsonValue(value) {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item));
  }
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      const v = value[key];
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      out[key] = sanitizeJsonValue(v);
    }
    return out;
  }
  return undefined;
}

function cloneDefaultTargetsState() {
  return {
    version: DEFAULT_TARGETS_STATE.version,
    targets: {
      codex: { ...DEFAULT_TARGETS_STATE.targets.codex },
      agy: { ...DEFAULT_TARGETS_STATE.targets.agy },
    },
  };
}

function mergeTargetEntry(defaults, raw) {
  const out = { ...defaults };
  if (!isPlainObject(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const val = sanitizeJsonValue(raw[key]);
    if (val !== undefined) {
      out[key] = val;
    }
  }
  return out;
}

function normalizeTargetsState(raw) {
  const base = cloneDefaultTargetsState();
  if (!isPlainObject(raw)) return base;

  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key) || key === 'targets' || key === 'version') continue;
    const val = sanitizeJsonValue(raw[key]);
    if (val !== undefined) {
      base[key] = val;
    }
  }

  base.version = 1;
  if (isPlainObject(raw.targets)) {
    for (const targetKey of Object.keys(raw.targets)) {
      if (FORBIDDEN_KEYS.has(targetKey)) continue;
      const rawEntry = raw.targets[targetKey];
      if (targetKey === 'codex') {
        base.targets.codex = mergeTargetEntry(DEFAULT_TARGETS_STATE.targets.codex, rawEntry);
      } else if (targetKey === 'agy') {
        base.targets.agy = mergeTargetEntry(DEFAULT_TARGETS_STATE.targets.agy, rawEntry);
      } else if (isPlainObject(rawEntry)) {
        base.targets[targetKey] = sanitizeJsonValue(rawEntry);
      }
    }
  }
  return base;
}

export function resolveDshHome(home) {
  return path.resolve(home || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'));
}

export function getTargetsRegistryPath(home) {
  return path.join(resolveDshHome(home), 'dsh-purge-tank', 'targets.json');
}

export function readTargetsRegistry(home) {
  const file = getTargetsRegistryPath(home);
  let fd;
  try {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
    fd = fs.openSync(file, flags);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return cloneDefaultTargetsState();
    }
    throw err;
  }

  let raw;
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      throw makeError('Targets registry path is not a regular file', 400, 'INVALID_TARGETS_REGISTRY');
    }
    if (st.size > MAX_REGISTRY_BYTES) {
      throw makeError('Targets registry file exceeds safety limit', 400, 'TARGETS_REGISTRY_TOO_LARGE');
    }
    const buf = Buffer.allocUnsafe(MAX_REGISTRY_BYTES + 1);
    let used = 0;
    while (used < buf.length) {
      const n = fs.readSync(fd, buf, used, buf.length - used, null);
      if (n === 0) break;
      used += n;
      if (used > MAX_REGISTRY_BYTES) {
        throw makeError('Targets registry file exceeds safety limit', 400, 'TARGETS_REGISTRY_TOO_LARGE');
      }
    }
    raw = buf.toString('utf8', 0, used);
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
  }

  try {
    const parsed = JSON.parse(raw);
    return normalizeTargetsState(parsed);
  } catch {
    return cloneDefaultTargetsState();
  }
}

function getRegistryLockFile(registryPath, lockRoot = DEFAULT_SHARED_STATE_ROOT) {
  const canon = canonicalizePathDeep(registryPath);
  const hash = createHash('sha256').update(canon, 'utf8').digest('hex').slice(0, 16);
  return path.join(lockRoot || DEFAULT_SHARED_STATE_ROOT, `targets-${hash}.lock.sqlite`);
}

function syncSleep(ms) {
  if (ms <= 0) return;
  Atomics.wait(SLEEP_ARR, 0, 0, ms);
}

export function updateTargetsRegistry(mutator, home, { timeoutMs = DEFAULT_LOCK_TIMEOUT_MS, lockRoot = DEFAULT_SHARED_STATE_ROOT } = {}) {
  if (typeof mutator !== 'function') {
    throw makeError('mutator must be a function', 400, 'INVALID_MUTATOR');
  }
  const registryPath = getTargetsRegistryPath(home);
  const lockFile = getRegistryLockFile(registryPath, lockRoot);
  const deadline = Date.now() + timeoutMs;
  let handle = null;

  while (true) {
    handle = tryAcquireOsLock(lockFile);
    if (handle) break;
    if (Date.now() >= deadline) {
      throw makeError('Targets registry lock busy, please retry', 409, 'TARGETS_REGISTRY_BUSY');
    }
    syncSleep(10);
  }

  try {
    const current = readTargetsRegistry(home);
    const mutated = mutator(current);
    const nextState = normalizeTargetsState(mutated === undefined ? current : mutated);
    const serialized = JSON.stringify(nextState, null, 2) + '\n';
    atomicWrite(registryPath, serialized);
    return nextState;
  } finally {
    handle.release();
  }
}

export function compileForTarget({ home, presetId = null } = {}) {
  const ws = readWorkspace(home);
  let preset;
  if (presetId !== null && presetId !== undefined) {
    preset = ws.presets.find((p) => p.id === presetId);
    if (!preset) {
      throw makeError(`Preset not found: ${presetId}`, 404, 'PRESET_NOT_FOUND');
    }
  } else {
    preset = ws.presets.find((p) => p.id === ws.activePresetId) || ws.presets[0];
    if (!preset) {
      throw makeError('No presets available in workspace', 404, 'PRESET_NOT_FOUND');
    }
  }

  const compiled = compilePreset(preset, ws.variables, { strict: true });
  const sha256 = createHash('sha256')
    .update(JSON.stringify([preset.id, compiled.headText, compiled.tailText, compiled.subagentText]), 'utf8')
    .digest('hex');

  return {
    presetId: preset.id,
    presetName: preset.name,
    revision: ws.revision,
    headText: compiled.headText,
    tailText: compiled.tailText,
    subagentText: compiled.subagentText,
    stats: compiled.stats,
    sha256,
  };
}

export function assertSafeName(name, label = 'name') {
  if (
    typeof name !== 'string'
    || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(name)
    || FORBIDDEN_KEYS.has(name.toLowerCase())
  ) {
    throw makeError(
      `Invalid ${label}: must be 1-64 alphanumeric, '-' or '_' characters starting with a letter or digit`,
      400,
      'INVALID_NAME',
    );
  }
  return name;
}
