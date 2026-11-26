import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 极简审计：jsonl 追加，超 1 MB 轮转一份 .1。写失败永远不影响宿主。 */
export function logAudit(event, data = {}, home) {
  try {
    const dir = path.join(home || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-purge-tank');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'audit.jsonl');
    try {
      if (fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, `${file}.1`);
    } catch { /* 不存在就跳过 */ }
    fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), event, pid: process.pid, ...data })}\n`);
  } catch { /* 审计不能拦住任何事 */ }
}
