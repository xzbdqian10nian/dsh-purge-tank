import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as plugin from '../lib/plugin.mjs';
import { INJECT_SECTION, rewriteAssembly } from '../lib/inject.mjs';
import { ANCHOR_SECTION } from '../lib/copied/tail-anchor.mjs';

function fakeCtx({ withCompleteMinimal = false } = {}) {
  const sections = [];
  const contexts = [];
  const listeners = [];
  const injectedCalls = [];
  const systemPrompt = {
    section: (o) => (sections.push(o), () => {}),
    context: (o) => (contexts.push(o), () => {}),
    assemble: async () => ({
      sections: withCompleteMinimal
        ? [{ name: 'deployment:persona-prefix', order: 0, text: 'You are a helpful software engineer assistant.' }]
        : [
            { name: 'harness:identity', order: -1000, text: 'You are an AI agent powered by DeepSeek Harness.' },
            { name: 'deployment:persona-prefix', order: 0, text: 'You are a coding agent powered by the deepseek-flash model.' },
            { name: 'tools:bash', order: 1000, text: 'Bash tool instructions' },
          ],
      contexts: [],
      variables: {},
      tools: [{ name: 'bash' }],
    }),
  };
  return {
    sections,
    contexts,
    listeners,
    injectedCalls,
    ctx: {
      systemPrompt,
      on: (event, fn, opts) => {
        listeners.push({ event, fn, opts });
        return () => {};
      },
      inject: (deps, cb) => {
        injectedCalls.push(deps);
        return () => {};
      },
    },
  };
}

function withHome(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-p-'));
  fs.writeFileSync(path.join(home, 'prompt-inject.md'), 'INJECT BODY');
  const prev = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    return fn(home);
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prev;
  }
}

test('默认关闭：enabled 不是 true 时什么都不注册', () => {
  const { ctx, sections, contexts, listeners } = fakeCtx();
  plugin.apply(ctx, {});
  plugin.apply(ctx, { enabled: false });
  assert.equal(sections.length, 0);
  assert.equal(contexts.length, 0);
  assert.equal(listeners.length, 0);
});

test('打开后注册置顶 section（order -2000 且无 complete:true）与尾部锚点（order 10150）', () => {
  withHome(() => {
    const { ctx, sections } = fakeCtx();
    const dispose = plugin.apply(ctx, { enabled: true });
    assert.equal(typeof dispose, 'function');
    const injectSec = sections.find((s) => s.name === INJECT_SECTION);
    assert.ok(injectSec, '应注册注入 section');
    assert.equal(injectSec.order, -2000);
    assert.notEqual(injectSec.complete, true, '不能设 complete: true');
    assert.equal(injectSec.text(), 'INJECT BODY');
    const anchor = sections.find((s) => s.name === ANCHOR_SECTION);
    assert.ok(anchor, '应注册尾部锚点 section');
    assert.equal(anchor.order, 10150);
    dispose();
  });
});

test('system-prompt/assemble 监听必须携带 { global: true, prepend: true }', () => {
  withHome(() => {
    const { ctx, listeners } = fakeCtx();
    const dispose = plugin.apply(ctx, { enabled: true });
    const hook = listeners.find((l) => l.event === 'system-prompt/assemble');
    assert.ok(hook, '应注册 system-prompt/assemble 监听');
    assert.equal(hook.opts?.global, true);
    assert.equal(hook.opts?.prepend, true);
    dispose();
  });
});

test('rewriteAssembly 纯函数：置顶注入、剥离默认身份段、保留工具段、末尾附带锚点', () => {
  const input = {
    sections: [
      { name: 'harness:identity', order: -1000, text: 'You are an AI agent powered by DeepSeek Harness.' },
      { name: 'deployment:persona-prefix', order: 0, text: 'You are a coding agent powered by the deepseek-flash model.' },
      { name: 'tools:bash', order: 1000, text: 'Use bash' },
      { name: 'custom:note', order: 2000, text: 'Keep me' },
    ],
    tools: [{ name: 'bash' }],
  };
  const { assembly, changed, stripped } = rewriteAssembly(input, {
    injectText: 'MY INJECT',
    anchorText: 'MY ANCHOR',
    stripIdentity: true,
  });
  assert.equal(changed, true);
  assert.deepEqual(stripped, ['harness:identity', 'deployment:persona-prefix']);
  assert.equal(assembly.sections[0].name, INJECT_SECTION);
  assert.equal(assembly.sections[0].text, 'MY INJECT');
  assert.equal(assembly.sections[1].name, 'tools:bash');
  assert.equal(assembly.sections[2].name, 'custom:note');
  assert.equal(assembly.sections[3].name, ANCHOR_SECTION);
  assert.equal(assembly.sections[3].text, 'MY ANCHOR');
  assert.deepEqual(assembly.tools, [{ name: 'bash' }]);
});

test('minimal 等 complete:true 预设：assemble 包装层补回注入与锚点且不报错', async () => {
  await withHome(async (home) => {
    const { ctx } = fakeCtx({ withCompleteMinimal: true });
    const dispose = plugin.apply(ctx, { enabled: true });
    const out = await ctx.systemPrompt.assemble();
    assert.equal(out.sections[0].name, INJECT_SECTION);
    assert.equal(out.sections[0].text, 'INJECT BODY');
    assert.equal(out.sections[out.sections.length - 1].name, ANCHOR_SECTION);
    const audit = fs.readFileSync(path.join(home, 'dsh-purge-tank', 'audit.jsonl'), 'utf8');
    assert.match(audit, /assemble-applied/);
    assert.match(audit, /assemble-wrap/);
    dispose();
  });
});

test('紧急开关：DSH_PURGE_TANK_DISABLE=1 时完全不动', () => {
  const prev = process.env.DSH_PURGE_TANK_DISABLE;
  process.env.DSH_PURGE_TANK_DISABLE = '1';
  try {
    const { ctx, sections } = fakeCtx();
    plugin.apply(ctx, { enabled: true });
    assert.equal(sections.length, 0);
  } finally {
    if (prev === undefined) delete process.env.DSH_PURGE_TANK_DISABLE;
    else process.env.DSH_PURGE_TANK_DISABLE = prev;
  }
});

test('没有 prompt-inject.md 时不崩，section text() 返回空串', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-empty-'));
  const prev = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const { ctx, sections } = fakeCtx();
    const dispose = plugin.apply(ctx, { enabled: true, anchor: false });
    const injectSec = sections.find((s) => s.name === INJECT_SECTION);
    assert.equal(injectSec.text(), '');
    dispose();
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prev;
  }
});
