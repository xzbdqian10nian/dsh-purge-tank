import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SUPPORTED, desktopRuntime, readDesktopVersion, resolveDesktopApp } from '../scripts/desktop-runtime.mjs';
import { detectInstalledDshVersion, detectHostTargets } from '../lib/updater.mjs';

function fakeWindowsInstall(version = SUPPORTED) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-win-'));
  const root = path.join(tmp, 'DeepSeek Harness');
  for (const rel of [
    'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib',
    'resources/runtime/primary-runtime/dependencies/node/bin',
    'resources/runtime/primary-runtime/dependencies/pnpm/bin',
    'resources/runtime/bin',
  ]) fs.mkdirSync(path.join(root, rel), { recursive: true });
  fs.writeFileSync(path.join(root, 'DeepSeek Harness.exe'), '');
  fs.writeFileSync(path.join(root, 'resources/runtime/bin/node.exe'), '');
  fs.writeFileSync(path.join(root, 'resources/runtime/desktop-runtime.json'), JSON.stringify({ release: { version } }));
  return root;
}

function fakeLinuxInstall(version = SUPPORTED) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-linux-'));
  const root = path.join(tmp, 'DeepSeek Harness');
  for (const rel of [
    'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib',
    'resources/runtime/primary-runtime/dependencies/node/bin',
    'resources/runtime/primary-runtime/dependencies/pnpm/bin',
    'resources/runtime/bin',
  ]) fs.mkdirSync(path.join(root, rel), { recursive: true });
  fs.writeFileSync(path.join(root, 'deepseek-harness'), '');
  fs.writeFileSync(path.join(root, 'resources/runtime/desktop-runtime.json'), JSON.stringify({ release: { version } }));
  return root;
}

test('Windows 安装目录解析：resources 大小写、exe/node.exe 与版本 JSON', () => {
  const root = fakeWindowsInstall();
  const app = resolveDesktopApp({ appPath: root, platform: 'win32' });
  assert.ok(app);
  assert.equal(app.platform, 'win32');
  assert.equal(app.executable, path.join(root, 'DeepSeek Harness.exe'));
  assert.equal(readDesktopVersion({ appPath: root, platform: 'win32' }), SUPPORTED);
  const rt = desktopRuntime({ appPath: root, platform: 'win32', infoPlistPath: '' });
  assert.equal(rt.version, SUPPORTED);
  assert.equal(rt.platform, 'win32');
  assert.match(rt.node, /node\.exe$/);
  assert.equal(detectInstalledDshVersion('', { appPath: root, platform: 'win32' }), SUPPORTED);
});

test('Linux 安装目录解析与版本读取', () => {
  const root = fakeLinuxInstall();
  const app = resolveDesktopApp({ appPath: root, platform: 'linux' });
  assert.ok(app);
  assert.equal(app.platform, 'linux');
  assert.equal(readDesktopVersion({ appPath: root, platform: 'linux' }), SUPPORTED);
  const rt = desktopRuntime({ appPath: root, platform: 'linux', infoPlistPath: '' });
  assert.equal(rt.version, SUPPORTED);
  assert.match(rt.executable, /deepseek-harness$/);
});

test('版本不符拒绝：Windows 安装目录读到错误版本时 desktopRuntime 明确报错', () => {
  const root = fakeWindowsInstall('0.2.9');
  assert.throws(() => desktopRuntime({ appPath: root, platform: 'win32', infoPlistPath: '' }), /Unsupported Desktop version: 0\.2\.9/);
});

test('updater detectHostTargets：Windows 安装通过桌面版本探测，未知时不抛异常', () => {
  const root = fakeWindowsInstall();
  const host = detectHostTargets({ infoPlistPath: '', appPath: root, platform: 'win32' });
  assert.equal(host.desktopVersion, SUPPORTED);
});
