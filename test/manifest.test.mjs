import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as plugin from '../lib/plugin.mjs';
import { verifyPackageEntryImport, verifyPackageManifestAndAssets } from '../lib/package-contract.mjs';
import { verifyPackage } from '../scripts/verify-package.mjs';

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
    for (const marker of ['shell.overlay', 'settings.section', 'heroWorkspaceRow', 'data-conversation-tabs', 'createPortal', '/dsh-purge-tank/workspace', '/dsh-purge-tank/update']) {
      assert.ok(src.includes(marker), `client.js 缺少关键挂点或槽位: ${marker}`);
    }
    const blocks = JSON.parse(fs.readFileSync(path.join(REPO, 'prompts', 'blocks.json'), 'utf8'));
    assert.ok(Array.isArray(blocks.blocks) && blocks.blocks.length >= 13, 'prompts/blocks.json 缺少标准模块');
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

test('插件顶层 inject 仅声明 systemPrompt 以兼容 CLI，且版本号与 package.json 一致', () => {
  assert.deepEqual(plugin.inject, ['systemPrompt']);
  assert.equal(plugin.VERSION, pkg.version, 'plugin.VERSION 必须与 package.json version 一致');
});

test('声明的入口和 bin 都存在', () => {
  const entries = [pkg.exports?.['.'], pkg.exports?.['./client'], pkg.main, pkg.bin?.['dsh-tank']].filter(Boolean);
  assert.ok(entries.length > 0);
  for (const rel of entries) {
    assert.ok(fs.existsSync(path.join(REPO, rel.replace(/^\.\//, ''))), `文件不存在: ${rel}`);
  }
});

function makeMinimalPackage(dir, { clientJs, mainExport = './lib/plugin.mjs' } = {}) {
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'locale'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'prompts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'dsh-purge-tank',
    version: '2.2.2',
    dshTarget: pkg.dshTarget,
    exports: { '.': mainExport, './client': './client.js' },
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
  }, null, 2));
  fs.writeFileSync(
    path.join(dir, 'lib/plugin.mjs'),
    "export const name = 'dsh-purge-tank';\nexport const inject = ['systemPrompt'];\nexport function apply() {}\n",
  );
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), 'plugins:\n  dsh-purge-tank:\n    enabled: false\n');
  fs.writeFileSync(path.join(dir, 'locale/zh.json'), JSON.stringify({ meta: { title: 't', description: 'd' } }));
  fs.writeFileSync(path.join(dir, 'locale/en.json'), JSON.stringify({ meta: { title: 't', description: 'd' } }));
  fs.writeFileSync(path.join(dir, 'icon.svg'), '<svg></svg>');
  fs.writeFileSync(path.join(dir, 'prompts/blocks.json'), JSON.stringify({
    blocks: [{ id: 'identity', title: 't', category: 'persona', slot: 'head', order: 10, content: 'hi' }],
  }));
  fs.writeFileSync(
    path.join(dir, 'client.js'),
    clientJs ?? "window.__ModuleLoader__.load({ id: 'dsh-purge-tank', factory() {} });\n",
  );
}

test('包契约校验：支持合法 --link 根符号链接，拒绝内部符号链接、无 ./ 前缀 exports 与注释掉的 client 注册', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-manifest-sec-'));
  const realPkg = path.join(tmp, 'real-pkg');
  const linkPkg = path.join(tmp, 'link-pkg');
  makeMinimalPackage(realPkg);
  fs.symlinkSync(realPkg, linkPkg);

  // 1. Root symlink allowed only with allowRootSymlink: true (installer/profile link), rejected by default (staging)
  await assert.rejects(() => verifyPackage(linkPkg), /symbolic link not allowed/);
  const verified = await verifyPackage(linkPkg, { allowRootSymlink: true });
  assert.equal(verified.name, 'dsh-purge-tank');

  // 2. Symlink INSIDE package files MUST still fail even when allowRootSymlink: true
  const outsideIcon = path.join(tmp, 'outside.svg');
  fs.writeFileSync(outsideIcon, '<svg></svg>');
  fs.rmSync(path.join(realPkg, 'icon.svg'));
  fs.symlinkSync(outsideIcon, path.join(realPkg, 'icon.svg'));
  await assert.rejects(() => verifyPackage(linkPkg, { allowRootSymlink: true }), /symbolic link not allowed/);

  // 3. exports['.'] without './' prefix must fail
  const noDotSlash = path.join(tmp, 'no-dotslash');
  makeMinimalPackage(noDotSlash, { mainExport: 'lib/plugin.mjs' });
  await assert.rejects(() => verifyPackageManifestAndAssets(noDotSlash), /must be a relative "\.\/\.\.\."/);

  // 4. Commented-out client.js registration must fail
  const commentedLine = path.join(tmp, 'comment-line');
  makeMinimalPackage(commentedLine, {
    clientJs: "// window.__ModuleLoader__.load({ id: 'dsh-purge-tank', factory() {} });\nconst x = 1;\n",
  });
  await assert.rejects(() => verifyPackageManifestAndAssets(commentedLine), /uncommented window\.__ModuleLoader__\.load/);

  const commentedBlock = path.join(tmp, 'comment-block');
  makeMinimalPackage(commentedBlock, {
    clientJs: "window.__ModuleLoader__.load({ /* id: 'dsh-purge-tank' */ id: 'other', factory() {} });\n",
  });
  await assert.rejects(() => verifyPackageManifestAndAssets(commentedBlock), /uncommented window\.__ModuleLoader__\.load/);

  // 5. Regular file inside a symlinked intermediate subdir (lib -> /outside/lib) must fail
  const outsideLib = path.join(tmp, 'outside-lib');
  fs.mkdirSync(outsideLib, { recursive: true });
  fs.writeFileSync(
    path.join(outsideLib, 'plugin.mjs'),
    "export const name = 'dsh-purge-tank';\nexport const inject = ['systemPrompt'];\nexport function apply() {}\n",
  );
  const symSubdirPkg = path.join(tmp, 'sym-subdir-pkg');
  makeMinimalPackage(symSubdirPkg);
  fs.rmSync(path.join(symSubdirPkg, 'lib'), { recursive: true, force: true });
  fs.symlinkSync(outsideLib, path.join(symSubdirPkg, 'lib'));
  await assert.rejects(() => verifyPackage(symSubdirPkg), /symbolic link not allowed/);

  // 6. Regex-literal spoofing must fail
  const regexSpoof = path.join(tmp, 'regex-spoof');
  makeMinimalPackage(regexSpoof, {
    clientJs: "const re = /window.__ModuleLoader__.load({ id: 'dsh-purge-tank' })/;\n",
  });
  await assert.rejects(() => verifyPackageManifestAndAssets(regexSpoof), /uncommented window\.__ModuleLoader__\.load/);

  // 7. Nested string id spoofing must fail
  const nestedStringSpoof = path.join(tmp, 'nested-string-spoof');
  makeMinimalPackage(nestedStringSpoof, {
    clientJs: "window.__ModuleLoader__.load({ x: \"id: 'dsh-purge-tank'\", id: 'other', factory() {} });\n",
  });
  await assert.rejects(() => verifyPackageManifestAndAssets(nestedStringSpoof), /uncommented window\.__ModuleLoader__\.load/);

  // 8. VM probe in verifyPackageEntryImport rejects missing factory function
  const missingFactoryPkg = path.join(tmp, 'missing-factory');
  makeMinimalPackage(missingFactoryPkg, {
    clientJs: "window.__ModuleLoader__.load({ id: 'dsh-purge-tank' });\n",
  });
  const mfRes = await verifyPackageManifestAndAssets(missingFactoryPkg);
  await assert.rejects(() => verifyPackageEntryImport(mfRes.entryFile, mfRes.packageRoot, mfRes.pkg));
});
