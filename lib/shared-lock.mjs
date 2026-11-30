import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_SHARED_STATE_ROOT = path.join(os.homedir(), '.dsh', 'dsh-purge-tank-shared');

const inProcessLocks = new Set();

export function canonicalizePathDeep(targetPath) {
  const resolved = path.resolve(targetPath);
  const missingParts = [];
  let cur = resolved;
  while (true) {
    try {
      const real = fs.realpathSync(cur);
      return missingParts.length > 0 ? path.join(real, ...missingParts.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) {
        return resolved;
      }
      missingParts.push(path.basename(cur));
      cur = parent;
    }
  }
}

export function fsyncDirBestEffort(dir) {
  try {
    const dirFd = fs.openSync(dir, 'r');
    try {
      fs.fsyncSync(dirFd);
    } finally {
      fs.closeSync(dirFd);
    }
  } catch { /* best-effort */ }
}

export function atomicWrite(filePath, content, mode = 0o600) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  try {
    const fd = fs.openSync(tmp, 'w', mode);
    try {
      fs.writeFileSync(fd, content, { encoding: 'utf8' });
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, filePath);
    fsyncDirBestEffort(dir);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

/**
 * Acquire a cross-process OS kernel advisory write lock backed by SQLite
 * (`BEGIN EXCLUSIVE`), guarded first by an in-process Set because POSIX
 * fcntl locks are per-PID.
 */
export function tryAcquireOsLock(lockFile) {
  const key = canonicalizePathDeep(lockFile);
  if (inProcessLocks.has(key)) {
    return null;
  }

  fs.mkdirSync(path.dirname(key), { recursive: true, mode: 0o700 });
  inProcessLocks.add(key);

  let db = null;
  let acquired = false;
  try {
    db = new DatabaseSync(key);
    db.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE;');
    acquired = true;
    let released = false;
    return {
      lockFile: key,
      release() {
        if (released) return;
        released = true;
        try {
          db.exec('ROLLBACK;');
        } catch { /* ignore */ }
        try {
          db.close();
        } catch { /* ignore */ }
        inProcessLocks.delete(key);
      },
    };
  } catch (err) {
    const isBusy = err?.errcode === 5 || /locked|busy/i.test(String(err?.message || ''));
    if (!isBusy) {
      throw err;
    }
    return null;
  } finally {
    if (!acquired) {
      try { db?.close(); } catch { /* ignore */ }
      inProcessLocks.delete(key);
    }
  }
}

export function isOsLockHeld(lockFile) {
  const key = canonicalizePathDeep(lockFile);
  if (inProcessLocks.has(key)) return true;
  const handle = tryAcquireOsLock(key);
  if (!handle) return true;
  handle.release();
  return false;
}
