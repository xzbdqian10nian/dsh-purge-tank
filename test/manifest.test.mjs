import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as plugin from '../lib/plugin.mjs';

const REPO = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));

test('声明 dsh.client 就必须有 ./client 导出、合法 client.js 与完整元数据', () => {
  if (pkg.dsh?.client) {
    const rel = pkg.exports?.['./client'];
    assert.ok(rel, "dsh.client 与 exports['./client'] 必须成对出现");
    const clientPath = path.join(REPO, rel);
    assert.ok(fs.existsSync(clientPath), `client 文件不存在: ${rel}`);
    const src = fs.readFileSync(clientPath, 'utf8');
    assert.ok(src.includes('window.__ModuleLoader__.load'), 'client.js 缺少 __ModuleLoader__.load');
    assert.ok(src.includes(`id: '${pkg.name}'`) || src.includes(`id: "${pkg.name}"`), 'client.js id 必须等于包名');
    for (const dep of ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-settings']) {
      assert.ok(pkg.dsh.client.inject?.includes(dep), `dsh.client.inject 缺少 ${dep}`);
    }
    for (const marker of ['shell.overlay', 'settings.section', 'heroWorkspaceRow', 'data-conversation-tabs', 'createPortal']) {
      assert.ok(src.includes(marker), `client.js 缺少关键挂点或槽位: ${marker}`);
    }
    execFileSync(process.execPath, ['--check', clientPath], { stdio: 'pipe' });
  }
  for (const lang of ['zh', 'en']) {
    const loc = JSON.parse(fs.readFileSync(path.join(REPO, 'locale', `${lang}.json`), 'utf8'));
    assert.ok(loc?.meta?.title && loc?.meta?.description, `locale/${lang}.json 缺少 meta`);
  }
  const icon = fs.readFileSync(path.join(REPO, 'icon.svg'), 'utf8');
  assert.ok(icon.includes('<svg'));
});

test('bundle 声明必须指向存在的 patch 文件且默认关闭', () => {
  const patchRel = pkg.dsh?.bundle?.patch;
  assert.ok(patchRel, '缺少 dsh.bundle.patch');
  const patchPath = path.join(REPO, patchRel.replace(/^\.\//, ''));
  assert.ok(fs.existsSync(patchPath), `patch 文件不存在: ${patchRel}`);
  const patch = fs.readFileSync(patchPath, 'utf8');
  assert.match(patch, /^\s+enabled: false$/m, '插件默认必须是关闭的');
  assert.ok(!patch.includes('workingDirectory'), 'bundle patch 顶层不能硬写 workingDirectory，否则 CLI 不激活');
});

test('插件顶层 inject 仅声明 systemPrompt 以兼容 CLI', () => {
  assert.deepEqual(plugin.inject, ['systemPrompt']);
});

test('声明的入口和 bin 都存在', () => {
  const entries = [pkg.exports?.['.'], pkg.exports?.['./client'], pkg.main, pkg.bin?.['dsh-tank']].filter(Boolean);
  assert.ok(entries.length > 0);
  for (const rel of entries) {
    assert.ok(fs.existsSync(path.join(REPO, rel.replace(/^\.\//, ''))), `文件不存在: ${rel}`);
  }
});
