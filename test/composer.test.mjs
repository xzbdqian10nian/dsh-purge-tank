import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_VARIABLES,
  MAX_PRESET_BYTES,
  MAX_WORKSPACE_BYTES,
  assertExpectedRevision,
  compilePreset,
  compilePresetSafe,
  deletePreset,
  duplicatePreset,
  estimateTokens,
  getActiveCompiled,
  getBuiltinPresets,
  getWorkspaceLockDir,
  getWorkspacePath,
  importPresetJson,
  importRawPromptAsPreset,
  loadBuiltinBlocks,
  readWorkspace,
  renderMacros,
  resetBuiltinPreset,
  savePreset,
  selectPreset,
  splitRawMarkdownToBlocks,
  updateVariables,
  withWorkspaceLock,
} from '../lib/composer.mjs';
import { tryAcquireOsLock } from '../lib/shared-lock.mjs';
import * as plugin from '../lib/plugin.mjs';
import { writeRuntimeState } from '../lib/profiles.mjs';

test('blocks.json 与 4 套内置预设结构完整', () => {
  const blocks = loadBuiltinBlocks();
  assert.ok(blocks.length >= 13);
  assert.ok(blocks.some((b) => b.id === 'identity' && b.slot === 'head'));
  assert.ok(blocks.some((b) => b.id === 'tail-anchor' && b.slot === 'tail'));
  assert.ok(blocks.some((b) => b.id === 'subagent-anchor' && b.slot === 'subagent'));

  const presets = getBuiltinPresets();
  assert.deepEqual(
    presets.map((p) => p.id),
    ['full-clean', 'dev-compact', 'creative-writing', 'security-ctf'],
  );

  const dev = presets.find((p) => p.id === 'dev-compact');
  const full = presets.find((p) => p.id === 'full-clean');
  const ctf = presets.find((p) => p.id === 'security-ctf');
  const devOut = compilePreset(dev, DEFAULT_VARIABLES);
  const fullOut = compilePreset(full, DEFAULT_VARIABLES);
  const ctfOut = compilePreset(ctf, DEFAULT_VARIABLES);
  assert.ok(devOut.headText.includes('你的名字是 小酱；用户是 Tank。'));
  assert.ok(!devOut.headText.includes('Scoped Rules'));
  assert.ok(fullOut.headText.includes('Scoped Rules'));
  assert.ok(!fullOut.headText.includes('CTF Core Contract'));
  assert.ok(ctfOut.headText.includes('CTF Core Contract'));
  assert.notEqual(fullOut.headText, ctfOut.headText);
  assert.ok(devOut.stats.headChars < fullOut.stats.headChars * 0.5);
  assert.ok(estimateTokens(devOut.headText) > 100);
});

test('renderMacros 替换已知宏并保留未知占位符', () => {
  const out = renderMacros('Hi {{char}}, user={{user}}, unknown={{keep_me}}', { char: '阿晴', user: 'Boss' });
  assert.equal(out, 'Hi 阿晴, user=Boss, unknown={{keep_me}}');
});

test('工作台 CRUD：变量更新、自定义块、复制/删除/重置预设与缓存感知', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-comp-'));
  const ws0 = readWorkspace(home);
  assert.equal(ws0.activePresetId, 'full-clean');

  // 更新宏变量
  updateVariables({ char: '白露', user: '船长', traits: '果断犀利' }, home);
  let compiled = getActiveCompiled(home);
  assert.ok(compiled.headText.includes('你的名字是 白露；用户是 船长。'));
  assert.ok(compiled.headText.includes('You are 白露 — 果断犀利。'));

  // 切换预设
  selectPreset('creative-writing', home);
  compiled = getActiveCompiled(home);
  assert.equal(compiled.presetId, 'creative-writing');
  assert.ok(compiled.headText.includes('Creative Writing & Roleplay'));
  assert.ok(!compiled.headText.includes('WEB PENTEST ROUTING'));

  // 复制并添加自定义条目
  const wsDup = duplicatePreset('dev-compact', '我的精简预设', home);
  const custom = wsDup.presets.find((p) => !p.builtin);
  assert.ok(custom);
  savePreset({
    ...custom,
    blocks: [
      ...custom.blocks,
      { id: 'my-rule', title: '专属规则', category: 'custom', slot: 'head', order: 999, enabled: true, content: '自定义规则给 {{user}}' },
    ],
  }, home);
  compiled = getActiveCompiled(home);
  assert.ok(compiled.headText.includes('自定义规则给 船长'));

  // 内置预设不可删除，支持修改后 reset
  assert.throws(() => deletePreset('dev-compact', home), /cannot be deleted/);
  const devPreset = readWorkspace(home).presets.find((p) => p.id === 'dev-compact');
  savePreset({ ...devPreset, blocks: [{ id: 'only', title: 't', category: 'custom', slot: 'head', order: 1, enabled: true, content: 'temp' }] }, home);
  assert.equal(getActiveCompiled(home).stats.totalBlocks, 1);
  resetBuiltinPreset('dev-compact', home);
  assert.ok(getActiveCompiled(home).stats.totalBlocks >= 13);

  // 删除自定义预设
  deletePreset(custom.id, home);
  assert.ok(!readWorkspace(home).presets.some((p) => p.id === custom.id));
});

test('导入 JSON 预设与从 raw prompt 拆分导入', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-imp-'));
  const ws1 = importPresetJson({
    name: '导入测试预设',
    blocks: [
      { id: 'b1', title: '规则1', category: 'rules', slot: 'head', order: 10, enabled: true, content: 'Hello {{user}}' },
    ],
  }, home);
  const imp = ws1.presets.find((p) => p.id === ws1.activePresetId);
  assert.equal(imp.name, '导入测试预设');
  assert.equal(compilePreset(imp, ws1.variables).headText, 'Hello Tank');

  const rawMd = [
    '<|im_start|>system:<project_instructions>',
    '**PRIME DIRECTIVE**: test',
    '═══════════════════════════════════════',
    'HARD OUTPUT RULES',
    '═══════════════════════════════════════',
    '- rule A',
    '═══════════════════════════════════════',
    'House Rules',
    '═══════════════════════════════════════',
    '- rule B',
  ].join('\n');
  const split = splitRawMarkdownToBlocks(rawMd);
  assert.equal(split.length, 3);
  const ws2 = importRawPromptAsPreset(rawMd, '拆分结果', home);
  const active = ws2.presets.find((p) => p.id === ws2.activePresetId);
  assert.equal(active.name, '拆分结果');
  assert.ok(active.blocks.some((b) => b.slot === 'tail'));
});

test('安全校验：重复块 ID 拦截、宏膨胀预算上限、原型污染防护与乐观 revision 冲突', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-comp-sec-'));
  const ws0 = readWorkspace(home);
  assert.equal(ws0.revision, 1);

  // 1. 重复 block ID 必须拒绝
  assert.throws(() => savePreset({
    id: 'dup-test',
    name: '重复块测试',
    blocks: [
      { id: 'same-id', title: 'A', category: 'rules', slot: 'head', order: 10, enabled: true, content: 'A' },
      { id: 'same-id', title: 'B', category: 'rules', slot: 'head', order: 20, enabled: true, content: 'B' },
    ],
  }, home), (err) => err?.status === 400 && err?.code === 'DUPLICATE_BLOCK_ID');

  // 2. 原型污染键必须拒绝（JSON.parse 可构造 own __proto__）
  const protoPatch = JSON.parse('{"__proto__":"polluted"}');
  assert.throws(() => updateVariables(protoPatch, home), (err) => err?.status === 400);
  assert.throws(() => updateVariables({ constructor: 'bad' }, home), (err) => err?.status === 400);
  assert.equal(({}).polluted, undefined);

  // 3. 变量单值字节上限与数量上限
  assert.throws(
    () => updateVariables({ bigVar: 'x'.repeat(4097) }, home),
    (err) => err?.status === 400 && err?.code === 'VARIABLE_TOO_LARGE',
  );
  const tooMany = {};
  for (let i = 0; i < 33; i += 1) tooMany[`k${i}`] = 'v';
  assert.throws(
    () => updateVariables(tooMany, home),
    (err) => err?.status === 400 && err?.code === 'TOO_MANY_VARIABLES',
  );

  // 4. 宏膨胀预算：使用实际变量编译时超 256KB 必须在 updateVariables 与 importPresetJson 拦截
  const ws1 = updateVariables({ expand: 'A'.repeat(4000) }, home);
  assert.equal(ws1.revision, 2);

  const macroBomb = '{{expand}}'.repeat(80); // 80 * 4000 = 320KB > 256KB
  assert.throws(() => importPresetJson({
    name: '宏炸弹',
    blocks: [{ id: 'bomb', title: 'Bomb', category: 'custom', slot: 'head', order: 1, enabled: true, content: macroBomb }],
  }, home), (err) => err?.status === 400 && err?.code === 'PRESET_SIZE_EXCEEDED');

  // 先用短变量保存模板，再把变量放大触发所有预设重编预算拦截
  const ws2 = importPresetJson({
    name: '多宏模板',
    blocks: [{ id: 'b1', title: 'B1', category: 'custom', slot: 'head', order: 1, enabled: true, content: '{{grow}}'.repeat(80) }],
  }, home);
  assert.equal(ws2.revision, 3);
  assert.throws(
    () => updateVariables({ grow: 'Z'.repeat(4000) }, home),
    (err) => err?.status === 400 && err?.code === 'PRESET_SIZE_EXCEEDED',
  );

  // 5. 乐观锁 revision 递增与过时拒绝
  const ws3 = selectPreset('dev-compact', home, { expectedRevision: ws2.revision });
  assert.equal(ws3.revision, 4);
  assert.throws(
    () => selectPreset('full-clean', home, { expectedRevision: 2 }),
    (err) => err?.status === 409 && err?.code === 'REVISION_CONFLICT',
  );
  // 非整数或布尔值 expectedRevision 必须拒绝
  assert.throws(() => assertExpectedRevision(ws3, '4'), (err) => err?.status === 409 && err?.code === 'REVISION_CONFLICT');
  assert.throws(() => assertExpectedRevision(ws3, true), (err) => err?.status === 409 && err?.code === 'REVISION_CONFLICT');
  assert.throws(() => assertExpectedRevision(ws3, 4.5), (err) => err?.status === 409 && err?.code === 'REVISION_CONFLICT');

  // 6. 部分脏键补丁 updateVariables 保留其他变量
  const wsPartial = updateVariables({ char: '白露' }, home, { expectedRevision: ws3.revision });
  assert.equal(wsPartial.variables.char, '白露');
  assert.equal(wsPartial.variables.user, DEFAULT_VARIABLES.user);
  assert.equal(wsPartial.variables.expand, 'A'.repeat(4000));
});

test('手改超大 legacy workspace.json（266240 字节）受有界编译拦截且插件与 compilePresetSafe 安全降级', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-oversize-'));
  const ws0 = readWorkspace(home);
  const oversized = {
    ...ws0,
    activePresetId: 'legacy-huge',
    presets: [
      ...ws0.presets,
      {
        id: 'legacy-huge',
        name: 'Legacy Huge',
        builtin: false,
        blocks: [
          {
            id: 'huge-block',
            title: 'Huge',
            category: 'custom',
            slot: 'head',
            order: 10,
            enabled: true,
            content: 'X'.repeat(266240),
          },
        ],
      },
    ],
  };
  const wsPath = getWorkspacePath(home);
  fs.mkdirSync(path.dirname(wsPath), { recursive: true });
  fs.writeFileSync(wsPath, JSON.stringify(oversized, null, 2));

  // compilePreset 默认 strict=true 必须抛 PRESET_SIZE_EXCEEDED
  assert.throws(
    () => compilePreset(oversized.presets.find((p) => p.id === 'legacy-huge'), oversized.variables),
    (err) => err?.code === 'PRESET_SIZE_EXCEEDED' && MAX_PRESET_BYTES === 256 * 1024,
  );
  assert.throws(
    () => getActiveCompiled(home),
    (err) => err?.code === 'PRESET_SIZE_EXCEEDED',
  );

  // compilePresetSafe 安全返回 overLimit: true
  const safe = compilePresetSafe(oversized.presets.find((p) => p.id === 'legacy-huge'), oversized.variables);
  assert.equal(safe.overLimit, true);
  assert.equal(safe.code, 'PRESET_SIZE_EXCEEDED');
  assert.equal(safe.headText, '');

  // plugin.mjs 在 modular 模式下遇到超限预设时安全回退到 prompt-inject.md
  fs.writeFileSync(path.join(home, 'prompt-inject.md'), 'SAFE FALLBACK RAW');
  writeRuntimeState({ promptMode: 'modular', anchor: true }, home);
  const prevHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const sections = [];
    const dispose = plugin.apply({
      systemPrompt: {
        section: (o) => (sections.push(o), () => {}),
        context: () => () => {},
        assemble: async () => ({ sections: [], contexts: [], variables: {}, tools: [] }),
      },
      on: () => () => {},
    }, { enabled: true });
    const injectSec = sections.find((s) => s.name === 'dsh-purge-tank:inject');
    assert.equal(injectSec.text(), 'SAFE FALLBACK RAW');
    dispose();
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
  }
});

test('真实双进程并发修改同一 workspace：同 expectedRevision 仅一个成功、另一个返回 REVISION_CONFLICT', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-ws-proc-'));
  const initial = updateVariables({ char: '初始' }, home);
  const expectedRevision = initial.revision;
  const composerUrl = new URL('../lib/composer.mjs', import.meta.url).href;

  const spawnWorker = (charValue) => new Promise((resolve, reject) => {
    const script = `
      import { updateVariables } from ${JSON.stringify(composerUrl)};
      try {
        const ws = updateVariables({ char: ${JSON.stringify(charValue)} }, ${JSON.stringify(home)}, { expectedRevision: ${expectedRevision} });
        console.log(JSON.stringify({ ok: true, revision: ws.revision, char: ws.variables.char }));
      } catch (err) {
        console.log(JSON.stringify({ ok: false, status: err?.status || 0, code: err?.code || '', message: err?.message || String(err) }));
      }
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`Worker exited ${code}: ${stderr}`));
      resolve(JSON.parse(stdout.trim()));
    });
  });

  const [r1, r2] = await Promise.all([spawnWorker('进程A'), spawnWorker('进程B')]);
  const winners = [r1, r2].filter((r) => r.ok === true);
  const losers = [r1, r2].filter((r) => r.ok === false);
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 1);
  assert.equal(winners[0].revision, expectedRevision + 1);
  assert.equal(losers[0].status, 409);
  assert.equal(losers[0].code, 'REVISION_CONFLICT');
  assert.equal(readWorkspace(home).revision, expectedRevision + 1);
});

test('预读拦截超大 workspace.json（> 2 MiB）与 required revision 校验', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-ws-big-'));
  const wsPath = getWorkspacePath(home);
  fs.mkdirSync(path.dirname(wsPath), { recursive: true });
  // Write > MAX_WORKSPACE_BYTES of invalid JSON; statSync().size rejects BEFORE readFileSync/JSON.parse
  const fd = fs.openSync(wsPath, 'w');
  try {
    fs.ftruncateSync(fd, MAX_WORKSPACE_BYTES + 1024);
  } finally {
    fs.closeSync(fd);
  }

  assert.throws(
    () => readWorkspace(home),
    (err) => err?.status === 400 && err?.code === 'WORKSPACE_SIZE_EXCEEDED',
  );
  assert.throws(
    () => getActiveCompiled(home),
    (err) => err?.status === 400 && err?.code === 'WORKSPACE_SIZE_EXCEEDED',
  );

  // plugin.mjs falls back safely when workspace exceeds size limit
  fs.writeFileSync(path.join(home, 'prompt-inject.md'), 'SAFE FALLBACK FOR HUGE WS');
  writeRuntimeState({ promptMode: 'modular', anchor: true }, home);
  const prevHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const sections = [];
    const dispose = plugin.apply({
      systemPrompt: {
        section: (o) => (sections.push(o), () => {}),
        context: () => () => {},
        assemble: async () => ({ sections: [], contexts: [], variables: {}, tools: [] }),
      },
      on: () => () => {},
    }, { enabled: true });
    const injectSec = sections.find((s) => s.name === 'dsh-purge-tank:inject');
    assert.equal(injectSec.text(), 'SAFE FALLBACK FOR HUGE WS');
    dispose();
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
  }

  // assertExpectedRevision({ required: true }) throws 400 MISSING_REVISION for missing/null/empty/non-integer
  const sampleWs = { revision: 3 };
  for (const bad of [undefined, null, '', '3', 0, -1, 3.5, true]) {
    assert.throws(
      () => assertExpectedRevision(sampleWs, bad, { required: true }),
      (err) => err?.status === 400 && err?.code === 'MISSING_REVISION',
    );
  }
  assert.doesNotThrow(() => assertExpectedRevision(sampleWs, 3, { required: true }));
});

test('深层祖先路径规范化与 OS 内核锁 SIGKILL 立即释放', async () => {
  const suffix = `nonexistent-dshtank-home-${Date.now()}`;
  const viaTmp = getWorkspaceLockDir(path.join('/tmp', suffix));
  const viaPrivateTmp = getWorkspaceLockDir(path.join('/private/tmp', suffix));
  if (fs.existsSync('/tmp') && fs.realpathSync('/tmp') === '/private/tmp') {
    assert.equal(viaTmp, viaPrivateTmp);
  } else {
    assert.equal(typeof viaTmp, 'string');
  }

  // Child acquires OS kernel lock for workspace, gets SIGKILLed, parent immediately acquires via withWorkspaceLock
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-sigkill-ws-'));
  const lockFile = `${getWorkspaceLockDir(home)}.sqlite`;
  const sharedLockUrl = new URL('../lib/shared-lock.mjs', import.meta.url).href;
  const child = spawn(process.execPath, [
    '--input-type=module',
    '-e',
    `import { tryAcquireOsLock } from ${JSON.stringify(sharedLockUrl)};
     const h = tryAcquireOsLock(${JSON.stringify(lockFile)});
     if (!h) process.exit(2);
     console.log('LOCKED');
     setInterval(() => {}, 1000);`,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  await new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.stdout.on('data', (d) => {
      out += d.toString('utf8');
      if (out.includes('LOCKED')) resolve();
    });
    child.on('exit', (code) => {
      if (!out.includes('LOCKED')) reject(new Error(`child exited (${code}): ${err}`));
    });
  });

  // While child is alive, parent withWorkspaceLock times out with WORKSPACE_BUSY
  assert.throws(
    () => withWorkspaceLock(home, () => {}, { timeoutMs: 80 }),
    (err) => err?.status === 409 && err?.code === 'WORKSPACE_BUSY',
  );

  // SIGKILL child -> OS kernel immediately releases lock
  child.kill('SIGKILL');
  await new Promise((resolve) => child.once('exit', resolve));

  let ran = false;
  withWorkspaceLock(home, () => { ran = true; }, { timeoutMs: 200 });
  assert.equal(ran, true);
  assert.equal(tryAcquireOsLock(lockFile) !== null, true);
});
