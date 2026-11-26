#!/usr/bin/env node
/**
 * 启动前体检：同时检查 desktop 与 headless 两个 profile 实际会加载的那一份，
 * 避免仓库已修但 node_modules 里还是旧拷贝（file: 协议历史坑）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const REPO_PKG = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const PKG_NAME = 'dsh-purge-tank';
const home = path.resolve(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'));
const fail = [];
const ok = [];

function check(name, fn) {
  try {
    ok.push([name, fn()]);
  } catch (e) {
    fail.push([name, e.message]);
  }
}

for (const surface of ['desktop', 'headless']) {
  const profile = path.join(home, 'profiles', surface);
  check(`[${surface}] profile/package.json 依赖与 bundles`, () => {
    const d = JSON.parse(fs.readFileSync(path.join(profile, 'package.json'), 'utf8'));
    const dep = d.dependencies?.[PKG_NAME];
    if (!dep || !dep.startsWith('link:')) {
      throw new Error(`dependencies['${PKG_NAME}'] 应为 link: 协议（当前: ${dep || '缺失'}）`);
    }
    if (!d.dsh?.profile?.bundles?.includes(PKG_NAME)) {
      throw new Error(`bundles 里没有 ${PKG_NAME}`);
    }
    if (d.dependencies?.['dsh-purge'] || d.dsh?.profile?.bundles?.includes('dsh-purge') ||
        d.dependencies?.['dsh-purge-yg'] || d.dsh?.profile?.bundles?.includes('dsh-purge-yg')) {
      throw new Error('仍残留旧 dsh-purge / dsh-purge-yg 依赖或 bundle');
    }
    return dep;
  });

  check(`[${surface}] 已安装副本指向真实仓库`, () => {
    const p = path.join(profile, 'node_modules', PKG_NAME);
    if (!fs.existsSync(p)) throw new Error(`node_modules 里没有 ${PKG_NAME}`);
    const real = fs.realpathSync(p);
    if (real !== fs.realpathSync(REPO)) {
      throw new Error(`实际指向 ${real}，并非 ${REPO}`);
    }
    return real;
  });

  check(`[${surface}] 已安装版本与 client 导出一致`, () => {
    const pkgPath = path.join(profile, 'node_modules', PKG_NAME, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.version !== REPO_PKG.version) {
      throw new Error(`版本不一致：installed=${pkg.version}, repo=${REPO_PKG.version}`);
    }
    if (pkg.dsh?.client) {
      const clientRel = pkg.exports?.['./client'];
      if (!clientRel || !fs.existsSync(path.join(profile, 'node_modules', PKG_NAME, clientRel))) {
        throw new Error('声明了 dsh.client 但缺少 ./client 文件');
      }
    }
    return `${pkg.name}@${pkg.version}`;
  });

  check(`[${surface}] cordis.patch.yml 已打开`, () => {
    const t = fs.readFileSync(path.join(profile, 'cordis.patch.yml'), 'utf8');
    const cleanText = t.replace(/^\s*#.*$/gm, '');
    if (!/dsh-purge-tank[\s\S]{0,160}enabled:\s*true/.test(cleanText)) {
      throw new Error('cordis.patch.yml 里没有 enabled: true');
    }
    return 'enabled: true';
  });
}

check('注入文件存在', () => {
  const f = path.join(home, 'prompt-inject.md');
  const st = fs.statSync(f);
  if (!st.size) throw new Error('prompt-inject.md 为空');
  return `${st.size} bytes`;
});

for (const [n, v] of ok) console.log(`✓ ${n}: ${v}`);
for (const [n, m] of fail) console.log(`✗ ${n}: ${m}`);
console.log(fail.length ? `\n${fail.length} 项不通过` : '\n全部通过，desktop 与 headless 均就绪');
process.exitCode = fail.length ? 1 : 0;
