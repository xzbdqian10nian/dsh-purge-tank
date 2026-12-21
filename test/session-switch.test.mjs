import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clearSessionSwitch,
  getSessionSwitchPath,
  isSessionSwitchOn,
  listSessionSwitches,
  normalizeSessionId,
  readSessionSwitches,
  setSessionSwitch,
  writeSessionSwitches,
} from '../lib/session-switch.mjs';
import { createWebApiHandlers } from '../lib/web-api.mjs';
import * as plugin from '../lib/plugin.mjs';

function tmpHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-sw-'));
}

test('默认关闭：无状态文件、未知会话、合法但未登记的会话全部返回关闭', () => {
  const home = tmpHome();
  assert.deepEqual(listSessionSwitches(home), []);
  assert.equal(isSessionSwitchOn(home, 'session-never-opened'), false);
  assert.equal(isSessionSwitchOn(home, ''), false);
  assert.equal(isSessionSwitchOn(home, '../evil'), false);
  assert.equal(isSessionSwitchOn(home, null), false);
  assert.equal(readSessionSwitches(home).ids.length, 0);
});

test('开启/关闭单个会话：互不影响，写入原子且规范化排序', () => {
  const home = tmpHome();
  const r1 = setSessionSwitch(home, 'session-b', true);
  assert.equal(r1.enabled, true);
  assert.deepEqual(r1.ids, ['session-b']);
  const r2 = setSessionSwitch(home, 'session-a', true);
  assert.deepEqual(r2.ids, ['session-a', 'session-b']);
  assert.equal(isSessionSwitchOn(home, 'session-a'), true);
  assert.equal(isSessionSwitchOn(home, 'session-b'), true);
  assert.equal(isSessionSwitchOn(home, 'session-c'), false);

  // 重复开启幂等
  const r3 = setSessionSwitch(home, 'session-a', true);
  assert.deepEqual(r3.ids, ['session-a', 'session-b']);

  // 关闭其中一个，另一个保持开启
  const r4 = setSessionSwitch(home, 'session-a', false);
  assert.equal(r4.enabled, false);
  assert.deepEqual(r4.ids, ['session-b']);
  assert.equal(isSessionSwitchOn(home, 'session-a'), false);
  assert.equal(isSessionSwitchOn(home, 'session-b'), true);

  // 关闭不存在的会话不报错
  const r5 = setSessionSwitch(home, 'session-ghost', false);
  assert.deepEqual(r5.ids, ['session-b']);

  const raw = JSON.parse(fs.readFileSync(getSessionSwitchPath(home), 'utf8'));
  assert.deepEqual(raw.enabled, ['session-b']);
  assert.equal(clearSessionSwitch(home, 'session-b'), true);
  assert.deepEqual(listSessionSwitches(home), []);

  assert.throws(() => setSessionSwitch(home, '../bad', true), /Invalid sessionId/);
  assert.equal(normalizeSessionId('  session-trim  '), 'session-trim');
  assert.equal(normalizeSessionId('bad id'), null);
  writeSessionSwitches(home, ['z', 'a', 'z']);
  assert.deepEqual(listSessionSwitches(home), ['a', 'z']);
});

test('损坏或超大状态文件安全回退为全部关闭', () => {
  const home = tmpHome();
  fs.mkdirSync(path.dirname(getSessionSwitchPath(home)), { recursive: true });
  fs.writeFileSync(getSessionSwitchPath(home), '{not json');
  assert.deepEqual(listSessionSwitches(home), []);
  assert.equal(isSessionSwitchOn(home, 'session-x'), false);

  fs.writeFileSync(getSessionSwitchPath(home), JSON.stringify({ version: 1, enabled: ['session-x'] }));
  assert.equal(isSessionSwitchOn(home, 'session-x'), true);
  fs.writeFileSync(getSessionSwitchPath(home), 'x'.repeat(600 * 1024));
  assert.deepEqual(listSessionSwitches(home), []);
});

test('web-api /dsh-purge-tank/session：GET/POST 读写开关，非法输入返回 400', async () => {
  const home = tmpHome();
  const handlers = createWebApiHandlers({ home, version: '2.2.2' });
  const { Readable } = await import('node:stream');

  function req({ method = 'GET', url = '/dsh-purge-tank/session', headers = {}, body = null } = {}) {
    const r = Readable.from(body === null ? [] : [Buffer.from(JSON.stringify(body))]);
    r.method = method;
    r.url = url;
    r.headers = headers;
    r.socket = { remoteAddress: '127.0.0.1' };
    return r;
  }
  function res() {
    let status = 200; let raw = '';
    return {
      writeHead(s) { status = s; },
      end(c) { raw += String(c || ''); },
      get data() { return { status, body: raw ? JSON.parse(raw) : null }; },
    };
  }

  let r = res();
  await handlers['/dsh-purge-tank/session'](req(), r);
  assert.equal(r.data.status, 200);
  assert.deepEqual(r.data.body.sessions.enabledIds, []);

  r = res();
  await handlers['/dsh-purge-tank/session'](req({
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: { sessionId: 'session-1', enabled: true },
  }), r);
  assert.equal(r.data.status, 200);
  assert.equal(r.data.body.enabled, true);
  assert.deepEqual(r.data.body.sessions.enabledIds, ['session-1']);

  r = res();
  await handlers['/dsh-purge-tank/session'](req({ url: '/dsh-purge-tank/session?sessionId=session-1' }), r);
  assert.equal(r.data.status, 200);
  assert.equal(r.data.body.enabled, true);

  r = res();
  await handlers['/dsh-purge-tank/session'](req({ url: '/dsh-purge-tank/session?sessionId=session-2' }), r);
  assert.equal(r.data.status, 200);
  assert.equal(r.data.body.enabled, false);

  r = res();
  await handlers['/dsh-purge-tank/session'](req({
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: { sessionId: 'session-1', enabled: false },
  }), r);
  assert.equal(r.data.status, 200);
  assert.equal(r.data.body.enabled, false);
  assert.deepEqual(r.data.body.sessions.enabledIds, []);

  r = res();
  await handlers['/dsh-purge-tank/session'](req({
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: { sessionId: '../evil', enabled: true },
  }), r);
  assert.equal(r.data.status, 400);

  r = res();
  await handlers['/dsh-purge-tank/session'](req({
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: { sessionId: 'session-1', enabled: 'yes' },
  }), r);
  assert.equal(r.data.status, 400);
});

test('插件 apply：未开启会话不注入也不剥离；开启后正常注入并在关闭后立即撤回', async () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'prompt-inject.md'), 'INJECT BODY');
  const prev = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const sections = [];
    const listeners = [];
    const ctx = {
      systemPrompt: {
        section: (o) => (sections.push(o), () => {}),
        context: () => () => {},
        assemble: async () => ({
          sections: [
            { name: 'harness:identity', order: -1000, text: 'You are an AI agent powered by DeepSeek Harness.' },
            { name: 'deployment:persona-prefix', order: 0, text: 'You are a coding agent powered by the deepseek-flash model.' },
            { name: 'tools:bash', order: 1000, text: 'tool doc' },
          ],
          contexts: [], variables: {}, tools: [],
        }),
      },
      on: (e, fn) => (listeners.push([e, fn]), () => {}),
      inject: () => () => {},
    };
    const dispose = plugin.apply(ctx, { enabled: true });

    // default OFF：0.3.0 撤回语义返回空文本 section，触发宿主撤回旧注入
    const off = await ctx.systemPrompt.assemble({ session: { id: 'session-switch-a' } });
    const offInject = off.sections.find((s) => s.name === 'dsh-purge-tank:inject');
    const offAnchor = off.sections.find((s) => s.name === 'dsh-purge:anchor');
    assert.equal(offInject && offInject.text, '');
    assert.equal(offAnchor && offAnchor.text, '');
    assert.ok(off.sections.some((s) => s.name === 'harness:identity'));

    // enable only this session
    setSessionSwitch(home, 'session-switch-a', true);
    const on = await ctx.systemPrompt.assemble({ session: { id: 'session-switch-a' } });
    assert.deepEqual(on.sections.map((s) => s.name), ['dsh-purge-tank:inject', 'tools:bash', 'dsh-purge:anchor']);
    assert.equal(on.sections[0].text, 'INJECT BODY');

    // another session stays off（同样显式撤回，不影响宿主原生段）
    const other = await ctx.systemPrompt.assemble({ session: { id: 'session-switch-b' } });
    assert.equal(other.sections.find((s) => s.name === 'dsh-purge-tank:inject').text, '');
    assert.ok(other.sections.some((s) => s.name === 'harness:identity'));

    // disable: next assembly returns empty inject/anchor sections so 0.3.0 retires old text
    setSessionSwitch(home, 'session-switch-a', false);
    const offAgain = await ctx.systemPrompt.assemble({ session: { id: 'session-switch-a' } });
    assert.equal(offAgain.sections.find((s) => s.name === 'dsh-purge-tank:inject').text, '');
    assert.equal(offAgain.sections.find((s) => s.name === 'dsh-purge:anchor').text, '');
    assert.ok(offAgain.sections.some((s) => s.name === 'harness:identity'));

    dispose();
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prev;
  }
});

test('子代理/侧分支通过 parentSession 继承父会话开关，且环安全', async () => {
  const { isSessionEffectiveOn } = await import('../lib/session-switch.mjs');
  const home = tmpHome();
  setSessionSwitch(home, 'parent-on', true);
  const parents = { 'child-on': 'parent-on', 'child-off': 'parent-off', 'loop-a': 'loop-b', 'loop-b': 'loop-a' };
  assert.equal(isSessionEffectiveOn(home, 'child-on', { parentOf: (id) => parents[id] }), true);
  assert.equal(isSessionEffectiveOn(home, 'child-off', { parentOf: (id) => parents[id] }), false);
  assert.equal(isSessionEffectiveOn(home, 'loop-a', { parentOf: (id) => parents[id] }), false);
});

test('retractAssembly：关闭时显式返回空的 inject/anchor section，0.3.0 才能撤回已提交指令', async () => {
  const { retractAssembly } = await import('../lib/inject.mjs');
  const input = {
    sections: [
      { name: 'harness:identity', order: -1000, text: 'You are an AI agent powered by DeepSeek Harness.' },
      { name: 'dsh-purge-tank:inject', order: -2000, text: 'OLD PERSONA INJECT' },
      { name: 'tools:bash', order: 1000, text: 'tool docs' },
      { name: 'dsh-purge:anchor', order: 10150, text: 'OLD ANCHOR' },
    ],
    tools: [],
  };
  const out = retractAssembly(input);
  assert.equal(out.changed, true);
  assert.equal(out.assembly.sections.length, 4);
  assert.equal(out.assembly.sections.find((s) => s.name === 'dsh-purge-tank:inject').text, '');
  assert.equal(out.assembly.sections.find((s) => s.name === 'dsh-purge:anchor').text, '');
  assert.equal(out.assembly.sections.find((s) => s.name === 'harness:identity').text, 'You are an AI agent powered by DeepSeek Harness.');
  assert.equal(out.assembly.sections.find((s) => s.name === 'tools:bash').text, 'tool docs');
  assert.equal(input.sections[1].text, 'OLD PERSONA INJECT', '原 assembly 不能被原地修改');

  // 若原 assembly 里已无插件的 section，也必须显式给出空 section，避免关闭会话被当作“未提及”。
  const bare = retractAssembly({ sections: [{ name: 'tools:bash', order: 1000, text: 'tool docs' }], tools: [] });
  assert.equal(bare.assembly.sections.find((s) => s.name === 'dsh-purge-tank:inject').text, '');
  assert.equal(bare.assembly.sections.find((s) => s.name === 'dsh-purge:anchor').text, '');
});
