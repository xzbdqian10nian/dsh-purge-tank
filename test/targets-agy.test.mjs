import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_VARIABLES, compilePreset, getBuiltinPresets } from '../lib/composer.mjs';
import {
  AGY_RULE_MAX_BYTES,
  AGY_RULE_SAFE_SPLIT_BYTES,
  DEFAULT_AGY_PLUGIN_NAME,
  buildAgyHookScript,
  inspectAgyTarget,
  installAgyTarget,
  resolveAgyConfigDir,
  splitForAgyRuleBudget,
  syncAgyTarget,
  uninstallAgyTarget,
  verifyAgyTarget,
} from '../lib/targets/agy.mjs';

function makeTempDir(prefix = 'agy-target-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runHook(pluginDir, pluginDataDir, payload) {
  const scriptPath = path.join(pluginDir, 'hooks', 'inject.mjs');
  const res = spawnSync(process.execPath, [scriptPath], {
    cwd: pluginDir,
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 10000,
    env: {
      ...process.env,
      PLUGIN_ROOT: pluginDir,
      PLUGIN_DATA: pluginDataDir,
    },
  });
  assert.equal(res.status, 0, `hook failed: ${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

test('resolveAgyConfigDir respects explicit path, AGY_CONFIG_DIR env, and default', () => {
  const prev = process.env.AGY_CONFIG_DIR;
  try {
    process.env.AGY_CONFIG_DIR = '/tmp/custom-agy-env';
    assert.equal(resolveAgyConfigDir('/tmp/explicit-agy'), path.resolve('/tmp/explicit-agy'));
    assert.equal(resolveAgyConfigDir(), path.resolve('/tmp/custom-agy-env'));
    delete process.env.AGY_CONFIG_DIR;
    assert.equal(resolveAgyConfigDir(), path.join(os.homedir(), '.gemini', 'config'));
  } finally {
    if (prev === undefined) delete process.env.AGY_CONFIG_DIR;
    else process.env.AGY_CONFIG_DIR = prev;
  }
});

test('splitForAgyRuleBudget handles empty, small, multi-paragraph >24KB, security-ctf, and single-line UTF-8 boundaries', () => {
  const empty = splitForAgyRuleBudget('');
  assert.equal(empty.ruleText, '');
  assert.equal(empty.overflowText, '');
  assert.equal(empty.truncated, false);
  assert.deepEqual(empty.warnings, []);

  const small = splitForAgyRuleBudget('Hello world\n\nSecond paragraph');
  assert.equal(small.ruleText, 'Hello world\n\nSecond paragraph');
  assert.equal(small.overflowText, '');
  assert.equal(small.truncated, false);

  // Multi-paragraph Chinese UTF-8 > 24KB
  const para = '这是一段中文系统提示词测试内容，用于验证按段落和字节预算安全切分。'.repeat(25);
  const bigMultiPara = Array.from({ length: 20 }, (_, i) => `## Section ${i + 1}\n${para}`).join('\n\n');
  assert.ok(Buffer.byteLength(bigMultiPara, 'utf8') > AGY_RULE_MAX_BYTES);

  const splitMulti = splitForAgyRuleBudget(bigMultiPara);
  assert.ok(Buffer.byteLength(splitMulti.ruleText, 'utf8') <= AGY_RULE_SAFE_SPLIT_BYTES);
  assert.ok(splitMulti.overflowText.length > 0);
  assert.equal(splitMulti.truncated, true);
  assert.ok(splitMulti.warnings.length > 0);
  assert.ok(!splitMulti.ruleText.includes('\uFFFD'));
  assert.ok(!splitMulti.overflowText.includes('\uFFFD'));
  assert.equal(`${splitMulti.ruleText}\n\n${splitMulti.overflowText}`, bigMultiPara);

  // Real >25KB security-ctf preset
  const ctfPreset = getBuiltinPresets().find((p) => p.id === 'security-ctf');
  assert.ok(ctfPreset);
  const ctfCompiled = compilePreset(ctfPreset, DEFAULT_VARIABLES);
  assert.ok(Buffer.byteLength(ctfCompiled.headText, 'utf8') > AGY_RULE_MAX_BYTES);

  const splitCtf = splitForAgyRuleBudget(ctfCompiled.headText);
  assert.ok(Buffer.byteLength(splitCtf.ruleText, 'utf8') <= AGY_RULE_SAFE_SPLIT_BYTES);
  assert.ok(splitCtf.overflowText.length > 0);
  assert.ok(splitCtf.warnings.length > 0);

  // Single giant line with 3-byte Chinese + 4-byte emoji (no newlines)
  const giantLine = '中文测试🚀'.repeat(4000);
  const splitLine = splitForAgyRuleBudget(giantLine, 1000);
  assert.ok(Buffer.byteLength(splitLine.ruleText, 'utf8') <= 1000);
  assert.ok(Buffer.byteLength(splitLine.ruleText, 'utf8') >= 990);
  assert.equal(splitLine.ruleText + splitLine.overflowText, giantLine);
  assert.ok(!splitLine.ruleText.includes('\uFFFD'));
  assert.ok(!splitLine.overflowText.includes('\uFFFD'));

  // Clamping above AGY_RULE_MAX_BYTES and down to 0
  const clampedHigh = splitForAgyRuleBudget(bigMultiPara, 999999);
  assert.ok(Buffer.byteLength(clampedHigh.ruleText, 'utf8') <= AGY_RULE_MAX_BYTES);

  const clampedZero = splitForAgyRuleBudget('abc', 0);
  assert.equal(clampedZero.ruleText, '');
  assert.equal(clampedZero.overflowText, 'abc');
  assert.equal(clampedZero.warnings.length, 1);
});

test('validates pluginName, tailMode, and rejects symlinked plugin directory', (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const compiled = { presetId: 'dev-compact', presetName: 'Dev', headText: '# Rule', tailText: 'Anchor', subagentText: '' };

  for (const badName of ['', '../evil', 'a/b', '__proto__', 'bad name']) {
    assert.throws(() => installAgyTarget(compiled, { agyConfigDir: root, pluginName: badName }), /Invalid pluginName/);
    assert.throws(() => uninstallAgyTarget({ agyConfigDir: root, pluginName: badName }), /Invalid pluginName/);
  }

  assert.throws(
    () => installAgyTarget(compiled, { agyConfigDir: root, tailMode: 'invalid-mode' }),
    /Invalid tailMode/,
  );

  // Symlink escape guard
  const outsideDir = path.join(root, 'outside');
  const pluginsDir = path.join(root, 'agy', 'plugins');
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.mkdirSync(pluginsDir, { recursive: true });
  fs.symlinkSync(outsideDir, path.join(pluginsDir, 'purge-tank'));

  assert.throws(
    () => installAgyTarget(compiled, { agyConfigDir: path.join(root, 'agy') }),
    /symlink|Unsafe/i,
  );
  assert.throws(
    () => uninstallAgyTarget({ agyConfigDir: path.join(root, 'agy') }),
    /symlink|Unsafe/i,
  );
});

test('dryRun leaves disk completely untouched', (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const ctfPreset = getBuiltinPresets().find((p) => p.id === 'security-ctf');
  const compiled = {
    presetId: ctfPreset.id,
    presetName: ctfPreset.name,
    ...compilePreset(ctfPreset, DEFAULT_VARIABLES),
  };

  const dry = installAgyTarget(compiled, { agyConfigDir: root, dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.pluginName, DEFAULT_AGY_PLUGIN_NAME);
  assert.ok(dry.ruleBytes > 0 && dry.ruleBytes <= AGY_RULE_SAFE_SPLIT_BYTES);
  assert.ok(dry.overflowBytes > 0);
  assert.ok(dry.warnings.length > 0);
  assert.ok(Array.isArray(dry.plannedFiles) && dry.plannedFiles.length === 5);
  assert.ok(dry.plannedFiles.some((p) => p.endsWith('plugin.json')));
  assert.ok(dry.plannedFiles.some((p) => p.endsWith('state.json')));
  assert.ok(dry.plannedFiles.some((p) => p.endsWith(path.join('rules', 'AGENTS.md'))));
  assert.ok(dry.plannedFiles.some((p) => p.endsWith('hooks.json')));
  assert.ok(dry.plannedFiles.some((p) => p.endsWith(path.join('hooks', 'inject.mjs'))));
  assert.equal(fs.existsSync(dry.pluginDir), false);

  const dryUninstall = uninstallAgyTarget({ agyConfigDir: root, dryRun: true });
  assert.equal(dryUninstall.ok, true);
  assert.equal(dryUninstall.dryRun, true);
  assert.equal(dryUninstall.existed, false);
});

test('full lifecycle: install -> inspect -> verify -> sync -> disable -> enable -> installHooks:false -> uninstall', (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const ctfPreset = getBuiltinPresets().find((p) => p.id === 'security-ctf');
  const compiled = {
    presetId: ctfPreset.id,
    presetName: ctfPreset.name,
    ...compilePreset(ctfPreset, DEFAULT_VARIABLES),
    sha256: 'sha-ctf-v1',
  };

  // 1. Install
  const installed = installAgyTarget(compiled, { agyConfigDir: root });
  assert.equal(installed.ok, true);
  assert.equal(installed.dryRun, false);
  assert.ok(installed.overflowBytes > 0);
  assert.ok(fs.existsSync(path.join(installed.pluginDir, 'plugin.json')));
  assert.ok(fs.existsSync(path.join(installed.pluginDir, 'hooks.json')));
  assert.ok(fs.existsSync(path.join(installed.pluginDir, 'hooks', 'inject.mjs')));
  assert.ok(fs.existsSync(path.join(installed.pluginDir, 'rules', 'AGENTS.md')));
  assert.equal(fs.existsSync(path.join(installed.pluginDir, 'hooks', 'hooks.json')), false);

  const hooksJson = JSON.parse(fs.readFileSync(path.join(installed.pluginDir, 'hooks.json'), 'utf8'));
  assert.equal(Object.hasOwn(hooksJson, 'hooks'), false);
  assert.ok(hooksJson[DEFAULT_AGY_PLUGIN_NAME]);
  assert.equal(hooksJson[DEFAULT_AGY_PLUGIN_NAME].enabled, true);

  // 2. Inspect
  const inspected = inspectAgyTarget({ agyConfigDir: root });
  assert.equal(inspected.installed, true);
  assert.equal(inspected.enabled, true);
  assert.equal(inspected.rules.exists, true);
  assert.ok(inspected.rules.bytes <= AGY_RULE_SAFE_SPLIT_BYTES);
  assert.equal(inspected.hooks.exists, true);
  assert.equal(inspected.hooks.scriptExists, true);

  // 3. Verify (including hook probes & live agy plugin validate --strict --json if present)
  const verified = verifyAgyTarget({ agyConfigDir: root, runLiveCli: true });
  assert.equal(verified.ok, true, `verify errors: ${verified.errors.join('; ')}`);
  if (verified.liveCli && !verified.liveCli.skipped) {
    assert.equal(verified.liveCli.status, 0);
    const blocking = verified.liveCli.findings.filter((f) => f.severity === 'error' || f.severity === 'warning');
    assert.deepEqual(blocking, []);
  }

  // 4. Sync with tailMode: 'session-start'
  const synced = syncAgyTarget(compiled, { agyConfigDir: root, tailMode: 'session-start' });
  assert.equal(synced.tailMode, 'session-start');
  const verifiedSession = verifyAgyTarget({ agyConfigDir: root, runLiveCli: true });
  assert.equal(verifiedSession.ok, true, `verify session-start errors: ${verifiedSession.errors.join('; ')}`);

  // 5. Disable -> removes rules/AGENTS.md, sets disabled: true in plugin.json & enabled: false in hooks.json
  const disabled = syncAgyTarget(compiled, { agyConfigDir: root, enabled: false });
  assert.equal(disabled.enabled, false);
  const inspectedDisabled = inspectAgyTarget({ agyConfigDir: root });
  assert.equal(inspectedDisabled.enabled, false);
  assert.equal(inspectedDisabled.pluginJson.disabled, true);
  assert.equal(inspectedDisabled.rules.exists, false);
  assert.equal(fs.existsSync(path.join(installed.pluginDir, 'rules')), false);
  const verifiedDisabled = verifyAgyTarget({ agyConfigDir: root, runLiveCli: true });
  assert.equal(verifiedDisabled.ok, true, `verify disabled errors: ${verifiedDisabled.errors.join('; ')}`);

  // 6. Re-enable -> restores rules/AGENTS.md and removes disabled flag
  const reenabled = syncAgyTarget(compiled, { agyConfigDir: root, enabled: true });
  assert.equal(reenabled.enabled, true);
  const inspectedEnabled = inspectAgyTarget({ agyConfigDir: root });
  assert.equal(inspectedEnabled.enabled, true);
  assert.equal(Object.hasOwn(inspectedEnabled.pluginJson, 'disabled'), false);
  assert.equal(inspectedEnabled.rules.exists, true);

  // 7. Sync with installHooks: false -> removes hooks.json and hooks/inject.mjs
  const noHooks = syncAgyTarget(compiled, { agyConfigDir: root, installHooks: false });
  assert.equal(noHooks.installHooks, false);
  assert.ok(noHooks.warnings.length > 0);
  assert.equal(fs.existsSync(path.join(installed.pluginDir, 'hooks.json')), false);
  assert.equal(fs.existsSync(path.join(installed.pluginDir, 'hooks')), false);
  const verifiedNoHooks = verifyAgyTarget({ agyConfigDir: root, runLiveCli: true });
  assert.equal(verifiedNoHooks.ok, true, `verify no-hooks errors: ${verifiedNoHooks.errors.join('; ')}`);

  // 8. Uninstall
  const uninstalled = uninstallAgyTarget({ agyConfigDir: root });
  assert.equal(uninstalled.ok, true);
  assert.equal(uninstalled.removed, true);
  assert.equal(fs.existsSync(installed.pluginDir), false);
  const inspectedAfter = inspectAgyTarget({ agyConfigDir: root });
  assert.equal(inspectedAfter.installed, false);
});

test('hooks/inject.mjs handles SessionStart, PreInvocation per-turn dedupe, disabled, and fail-open', (t) => {
  const root = makeTempDir();
  const dataDir = makeTempDir('agy-hook-data-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  assert.ok(buildAgyHookScript().startsWith('#!/usr/bin/env node\n'));

  const longHead = Array.from({ length: 30 }, (_, i) => `Paragraph ${i}: ${'X'.repeat(900)}`).join('\n\n');
  const compiled = {
    presetId: 'custom-long',
    presetName: 'Custom Long',
    headText: longHead,
    tailText: '[TAIL ANCHOR]',
    subagentText: '',
    sha256: 'hash-v1',
  };

  const res = installAgyTarget(compiled, { agyConfigDir: root, tailMode: 'per-turn' });
  const state = JSON.parse(fs.readFileSync(path.join(res.pluginDir, 'state.json'), 'utf8'));
  assert.ok(state.headOverflow.length > 0);

  // SessionStart in per-turn mode -> injects headOverflow only
  const s1 = runHook(res.pluginDir, dataDir, { hookEventName: 'SessionStart', conversationId: 'conv-a' });
  assert.deepEqual(s1, {
    injectSteps: [{ systemMessage: { systemMessage: state.headOverflow } }],
  });

  // PreInvocation turn 1 inv 1 -> injects tailText
  const p1 = runHook(res.pluginDir, dataDir, {
    hookEventName: 'PreInvocation',
    conversationId: 'conv-a',
    lastUserInput: 'hello',
    invocationNum: 1,
  });
  assert.deepEqual(p1, {
    injectSteps: [{ systemMessage: { systemMessage: '[TAIL ANCHOR]' } }],
  });

  // PreInvocation turn 1 inv 2 (same conversationId + lastUserInput + sha256) -> {}
  const p2 = runHook(res.pluginDir, dataDir, {
    hookEventName: 'PreInvocation',
    conversationId: 'conv-a',
    lastUserInput: 'hello',
    invocationNum: 2,
  });
  assert.deepEqual(p2, {});

  // Different conversationId with same lastUserInput -> injects
  const pOtherConv = runHook(res.pluginDir, dataDir, {
    hookEventName: 'PreInvocation',
    conversationId: 'conv-b',
    lastUserInput: 'hello',
    invocationNum: 1,
  });
  assert.deepEqual(pOtherConv, {
    injectSteps: [{ systemMessage: { systemMessage: '[TAIL ANCHOR]' } }],
  });

  // New user turn on conv-a -> injects again
  const p3 = runHook(res.pluginDir, dataDir, {
    hookEventName: 'PreInvocation',
    conversationId: 'conv-a',
    lastUserInput: 'next question',
    invocationNum: 1,
  });
  assert.deepEqual(p3, {
    injectSteps: [{ systemMessage: { systemMessage: '[TAIL ANCHOR]' } }],
  });

  // Updated state sha256 -> injects even with same lastUserInput
  syncAgyTarget({ ...compiled, sha256: 'hash-v2' }, { agyConfigDir: root, tailMode: 'per-turn' });
  const pUpdated = runHook(res.pluginDir, dataDir, {
    hookEventName: 'PreInvocation',
    conversationId: 'conv-a',
    lastUserInput: 'next question',
    invocationNum: 1,
  });
  assert.deepEqual(pUpdated, {
    injectSteps: [{ systemMessage: { systemMessage: '[TAIL ANCHOR]' } }],
  });

  // Switch to session-start -> SessionStart injects both overflow + tailText, PreInvocation returns {}
  syncAgyTarget({ ...compiled, sha256: 'hash-v2' }, { agyConfigDir: root, tailMode: 'session-start' });
  const s2 = runHook(res.pluginDir, dataDir, { hookEventName: 'SessionStart', conversationId: 'conv-a' });
  assert.deepEqual(s2, {
    injectSteps: [
      { systemMessage: { systemMessage: state.headOverflow } },
      { systemMessage: { systemMessage: '[TAIL ANCHOR]' } },
    ],
  });
  const pSessionMode = runHook(res.pluginDir, dataDir, {
    hookEventName: 'PreInvocation',
    conversationId: 'conv-a',
    lastUserInput: 'brand-new-turn',
    invocationNum: 1,
  });
  assert.deepEqual(pSessionMode, {});

  // Fail-open on unknown event and malformed stdin
  assert.deepEqual(runHook(res.pluginDir, dataDir, { hookEventName: 'PostToolUse' }), {});
  assert.deepEqual(runHook(res.pluginDir, dataDir, 'not valid json{{{'), {});

  // Disabled -> returns {} for all events
  syncAgyTarget(compiled, { agyConfigDir: root, enabled: false, tailMode: 'per-turn' });
  assert.deepEqual(runHook(res.pluginDir, dataDir, { hookEventName: 'SessionStart', conversationId: 'conv-a' }), {});
  assert.deepEqual(
    runHook(res.pluginDir, dataDir, {
      hookEventName: 'PreInvocation',
      conversationId: 'conv-a',
      lastUserInput: 'disabled-turn',
      invocationNum: 1,
    }),
    {},
  );
});
