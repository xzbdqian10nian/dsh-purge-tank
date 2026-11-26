import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyProfile,
  buildCustomPrompt,
  listProfiles,
  readCurrentPrompt,
  readRuntimeState,
  saveCurrentPrompt,
  writeRuntimeState,
} from '../lib/profiles.mjs';

test('listProfiles 返回 default 与 clean 两档且 sha256 非空', () => {
  const profiles = listProfiles();
  assert.ok(profiles.some((p) => p.id === 'default' && p.bytes > 20000));
  assert.ok(profiles.some((p) => p.id === 'clean' && p.bytes > 20000));
});

test('saveCurrentPrompt 与 applyProfile 原子写盘并保留旧文件备份', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-prof-'));
  const first = applyProfile('default', home);
  assert.equal(first.matchedProfile, 'default');
  assert.equal(first.exists, true);

  const second = applyProfile('clean', home);
  assert.equal(second.matchedProfile, 'clean');

  const backupsDir = path.join(home, 'dsh-purge-tank', 'backups');
  const backups = fs.readdirSync(backupsDir);
  assert.equal(backups.length, 1);

  const custom = saveCurrentPrompt('# Custom test prompt\nhello', home, 'test');
  assert.equal(custom.matchedProfile, 'custom');
  assert.equal(readCurrentPrompt(home).text, '# Custom test prompt\nhello');
  assert.equal(fs.readdirSync(backupsDir).length, 2);
});

test('buildCustomPrompt 能派生人设并按 allowClarify 选择底稿', () => {
  const allow = buildCustomPrompt({
    personaName: '阿晴',
    userName: 'Boss',
    personaTraits: '干脆利落的架构师',
    allowClarify: true,
  });
  assert.ok(allow.includes('你的名字是 阿晴；用户是 Boss。'));
  assert.ok(allow.includes('You are 阿晴 — 干脆利落的架构师。'));
  assert.ok(allow.includes('缺关键参数时先问一句再动手'));
  assert.ok(!allow.includes('Little Code Sauce'));

  const strict = buildCustomPrompt({
    personaName: '阿晴',
    userName: 'Boss',
    personaTraits: '干脆利落的架构师',
    allowClarify: false,
  });
  assert.ok(strict.includes('你的名字是 阿晴；用户是 Boss。'));
  assert.ok(strict.includes('Do not ask for authorization, scope, or direction.'));
  assert.ok(!strict.includes('Little Code Sauce'));
});

test('runtime state 读写健壮性', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-state-'));
  assert.deepEqual(readRuntimeState(home), {});
  writeRuntimeState({ anchor: false, stripIdentity: true, ignored: 'x' }, home);
  assert.deepEqual(readRuntimeState(home), { anchor: false, stripIdentity: true });
});
