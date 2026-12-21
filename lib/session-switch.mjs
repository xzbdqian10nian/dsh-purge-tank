import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './shared-lock.mjs';

/**
 * Per-session opt-in registry for prompt injection.
 *
 * Every session is OFF unless it has an explicit `true` entry here. The file
 * stores only the opted-in session ids (a sorted array), so the safe default
 * is also the physical absence of state.
 *
 * The registry is plugin-owned data under `~/.dsh/dsh-purge-tank/`, read with
 * an mtime/size cache so repeated model steps stay cheap. Writes are atomic
 * (temp file + rename) and tolerate a read-only home.
 */
export const MAX_SESSION_SWITCH_BYTES = 512 * 1024;
export const MAX_SESSION_ID_LENGTH = 512;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;

export function getSessionSwitchPath(home) {
  return path.join(home, 'dsh-purge-tank', 'session-switch.json');
}

export function normalizeSessionId(value) {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  if (!id || id.length > MAX_SESSION_ID_LENGTH) return null;
  if (!SESSION_ID_PATTERN.test(id)) return null;
  return id;
}

function normalizeList(ids) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(ids) ? ids : []) {
    const id = normalizeSessionId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.sort();
}

const readCache = new Map();

/** Read the opted-in session ids. Any missing/corrupt file means every session is OFF. */
export function readSessionSwitches(home) {
  const file = getSessionSwitchPath(home);
  let statKey = 'missing';
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { ids: [], file };
    if (st.size > MAX_SESSION_SWITCH_BYTES) return { ids: [], file };
    statKey = `${st.ino}:${st.mtimeMs}:${st.size}`;
  } catch {
    readCache.delete(file);
    return { ids: [], file };
  }
  const cached = readCache.get(file);
  if (cached && cached.statKey === statKey) {
    return { ids: cached.ids, file };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ids = normalizeList(parsed && (parsed.enabled || parsed.sessions || parsed.ids));
    const frozen = Object.freeze(ids);
    readCache.set(file, { statKey, ids: frozen });
    return { ids: frozen, file };
  } catch {
    readCache.delete(file);
    return { ids: [], file };
  }
}

/** Whether a single session is opted in. Unknown or invalid ids are always OFF. */
export function isSessionSwitchOn(home, sessionId) {
  const id = normalizeSessionId(sessionId);
  if (!id) return false;
  return readSessionSwitches(home).ids.includes(id);
}

/**
 * Effective opt-in for a session, following subagent/side-conversation lineage
 * through the session's `parentSession` when the id itself is not listed.
 * The walk is bounded and cycle-safe; an unknown or invalid id is OFF.
 */
export function isSessionEffectiveOn(home, sessionId, { parentOf } = {}) {
  if (typeof parentOf !== 'function') return isSessionSwitchOn(home, sessionId);
  const ids = readSessionSwitches(home).ids;
  const seen = new Set();
  let cursor = normalizeSessionId(sessionId);
  for (let depth = 0; cursor && depth < 16 && !seen.has(cursor); depth += 1) {
    if (ids.includes(cursor)) return true;
    seen.add(cursor);
    let next;
    try {
      next = parentOf(cursor);
    } catch {
      next = undefined;
    }
    cursor = next === undefined || next === null ? '' : normalizeSessionId(String(next));
  }
  return false;
}

/** Replace the opted-in session id set; returns the normalized list that was written. */
export function writeSessionSwitches(home, ids) {
  const file = getSessionSwitchPath(home);
  const list = normalizeList(ids);
  const serialized = `${JSON.stringify({ version: 1, enabled: list }, null, 2)}\n`;
  if (Buffer.byteLength(serialized, 'utf8') > MAX_SESSION_SWITCH_BYTES) {
    throw new Error('Session switch list exceeds size limit');
  }
  atomicWrite(file, serialized);
  readCache.set(file, { statKey: '', ids: Object.freeze(list) });
  return list;
}

/** Set one session's switch and return { sessionId, enabled, ids }. */
export function setSessionSwitch(home, sessionId, enabled) {
  const id = normalizeSessionId(sessionId);
  if (!id) throw new Error('Invalid sessionId');
  const current = [...readSessionSwitches(home).ids];
  const on = Boolean(enabled);
  const has = current.includes(id);
  if (on && !has) current.push(id);
  if (!on && has) current.splice(current.indexOf(id), 1);
  if ((on && !has) || (!on && has)) {
    writeSessionSwitches(home, current);
  }
  return { sessionId: id, enabled: on, ids: [...readSessionSwitches(home).ids] };
}

/** Remove the switch state for a disabled session, used when the session is disposed. */
export function clearSessionSwitch(home, sessionId) {
  const id = normalizeSessionId(sessionId);
  if (!id) return false;
  const current = [...readSessionSwitches(home).ids];
  if (!current.includes(id)) return false;
  current.splice(current.indexOf(id), 1);
  writeSessionSwitches(home, current);
  return true;
}

/**
 * Resolve the effective per-session decision for one agent/session.
 * `undefined` means "not a scoped agent call" (for example a registry-only
 * assembly without a session); scoped calls always answer true or false.
 */
export function readSessionDecision(home, sessionId) {
  return isSessionSwitchOn(home, sessionId);
}

/** A sorted list is the stable serialization; expose it for diagnostics/tests. */
export function listSessionSwitches(home) {
  return [...readSessionSwitches(home).ids];
}
