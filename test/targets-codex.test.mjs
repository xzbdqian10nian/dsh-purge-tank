import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectPreset } from '../lib/composer.mjs';
import {
  DEFAULT_TARGETS_STATE,
  assertSafeName,
  compileForTarget,
  getTargetsRegistryPath,
  readTargetsRegistry,
  resolveDshHome,
  updateTargetsRegistry,
} from '../lib/targets/common.mjs';
import {
  CODEX_AGENTS_MAX_BYTES,
  DEFAULT_CODEX_PROFILE,
  MANAGED_BEGIN,
  MANAGED_END,
  buildCodexHookScript,
  inspectCodexTarget,
  installCodexTarget,
  resolveCodexHome,
  syncCodexTarget,
  uninstallCodexTarget,
  verifyCodexTarget,
} from '../lib/targets/codex.mjs';

function makeTempDir(prefix = 'dshtank-codex-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function runHook(hookScriptPath, payloadStr) {
  const res = spawnSync(process.execPath, [hookScriptPath], {
    input: payloadStr,
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(res.status, 0, `hook exited non-zero: ${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

const HAS_CODEX_CLI = spawnSync('codex', ['--version'], { encoding: 'utf8' }).status === 0;

test('common.mjs: registry defaults, safe update, prototype pollution guard, assertSafeName, compileForTarget', (t) => {
  const dshHome = makeTempDir('dshtank-common-');
  t.after(() => fs.rmSync(dshHome, { recursive: true, force: true }));

  assert.equal(resolveDshHome(dshHome), path.resolve(dshHome));
  assert.equal(getTargetsRegistryPath(dshHome), path.join(dshHome, 'dsh-purge-tank', 'targets.json'));

  const initial = readTargetsRegistry(dshHome);
  assert.deepEqual(initial, DEFAULT_TARGETS_STATE);
  assert.notEqual(initial, DEFAULT_TARGETS_STATE);

  // Corrupt JSON falls back cleanly
  fs.mkdirSync(path.dirname(getTargetsRegistryPath(dshHome)), { recursive: true });
  fs.writeFileSync(getTargetsRegistryPath(dshHome), '{not-valid-json', 'utf8');
  assert.deepEqual(readTargetsRegistry(dshHome), DEFAULT_TARGETS_STATE);

  // Update registry + guard against __proto__/constructor/prototype
  const updated = updateTargetsRegistry((cur) => {
    cur.targets.codex.installed = true;
    cur.targets.codex.presetId = 'dev-compact';
    cur['__proto__'] = { polluted: true };
    cur.targets.codex['constructor'] = 'evil';
    cur.targets.codex['prototype'] = 'evil';
    return cur;
  }, dshHome);

  assert.equal(updated.targets.codex.installed, true);
  assert.equal(updated.targets.codex.presetId, 'dev-compact');
  assert.equal(Object.prototype.hasOwnProperty.call(updated, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(updated.targets.codex, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(updated.targets.codex, 'prototype'), false);
  assert.equal(({}).polluted, undefined);

  const reloaded = readTargetsRegistry(dshHome);
  assert.equal(reloaded.targets.codex.installed, true);
  assert.equal(reloaded.targets.codex.presetId, 'dev-compact');

  // assertSafeName
  assert.equal(assertSafeName('purge-tank', 'profileName'), 'purge-tank');
  assert.equal(assertSafeName('custom_Profile_01'), 'custom_Profile_01');
  for (const bad of ['../x', 'a/b', '', 'bad name', '-leading', 'constructor', 'prototype', 'a'.repeat(65), null, 123]) {
    assert.throws(() => assertSafeName(bad, 'profileName'), (err) => err.code === 'INVALID_NAME');
  }

  // compileForTarget
  const compiledActive = compileForTarget({ home: dshHome });
  assert.equal(compiledActive.presetId, 'full-clean');
  assert.ok(compiledActive.headText.length > 100);
  assert.ok(compiledActive.tailText.length > 10);
  assert.match(compiledActive.sha256, /^[a-f0-9]{64}$/);

  selectPreset('dev-compact', dshHome);
  const compiledDev = compileForTarget({ home: dshHome });
  assert.equal(compiledDev.presetId, 'dev-compact');
  assert.notEqual(compiledDev.sha256, compiledActive.sha256);

  const compiledExplicit = compileForTarget({ home: dshHome, presetId: 'creative-writing' });
  assert.equal(compiledExplicit.presetId, 'creative-writing');

  assert.throws(
    () => compileForTarget({ home: dshHome, presetId: 'does-not-exist' }),
    (err) => err.status === 404 && err.code === 'PRESET_NOT_FOUND',
  );
});

test('codex.mjs: rejects invalid options and dryRun leaves disk untouched', (t) => {
  const codexHome = makeTempDir('dshtank-codex-dry-');
  t.after(() => fs.rmSync(codexHome, { recursive: true, force: true }));

  const compiled = {
    presetId: 'dev-compact',
    presetName: '日常开发精简档',
    headText: 'HEAD_CONTENT',
    tailText: 'TAIL_CONTENT',
    subagentText: 'SUB_CONTENT',
    sha256: 'abc123',
  };

  assert.throws(() => installCodexTarget(compiled, { codexHome, mode: 'unknown' }), (e) => e.code === 'INVALID_MODE');
  assert.throws(() => installCodexTarget(compiled, { codexHome, tailMode: 'hourly' }), (e) => e.code === 'INVALID_TAIL_MODE');
  assert.throws(() => installCodexTarget(compiled, { codexHome, profileName: '../oops' }), (e) => e.code === 'INVALID_NAME');

  const dryInstall = installCodexTarget(compiled, {
    codexHome,
    mode: 'both',
    dryRun: true,
  });
  assert.equal(dryInstall.ok, true);
  assert.equal(dryInstall.dryRun, true);
  assert.ok(dryInstall.plannedFiles.length >= 5);
  assert.deepEqual(fs.readdirSync(codexHome), []);

  // Install then dryRun uninstall must also leave disk untouched
  installCodexTarget(compiled, { codexHome, mode: 'profile' });
  const beforeEntries = fs.readdirSync(codexHome).sort();
  const dryUninstall = uninstallCodexTarget({ codexHome, dryRun: true });
  assert.equal(dryUninstall.ok, true);
  assert.equal(dryUninstall.dryRun, true);
  assert.ok(dryUninstall.plannedFiles.length >= 2);
  assert.deepEqual(fs.readdirSync(codexHome).sort(), beforeEntries);
});

test('codex.mjs: modes (profile, agents, both, replace, hooks-only), config.toml untouched, AGENTS.md preservation & backup', (t) => {
  const codexHome = makeTempDir('dshtank-codex-modes-');
  t.after(() => fs.rmSync(codexHome, { recursive: true, force: true }));

  assert.equal(resolveCodexHome(codexHome), path.resolve(codexHome));

  const userConfig = 'model = "o3"\napproval_policy = "on-request"\n';
  const configPath = path.join(codexHome, 'config.toml');
  fs.writeFileSync(configPath, userConfig, 'utf8');

  const userAgents = '# My Custom Project Rules\n\nAlways keep tests green.\n';
  const agentsPath = path.join(codexHome, 'AGENTS.md');
  fs.writeFileSync(agentsPath, userAgents, 'utf8');

  const compiled = {
    presetId: 'dev-compact',
    presetName: 'Dev Compact',
    headText: 'HEAD_RULES_ALPHA',
    tailText: 'TAIL_ANCHOR_OMEGA',
    subagentText: 'SUB_ANCHOR',
    sha256: 'hash-1',
  };

  // 1. profile mode: writes profile TOML, does NOT modify AGENTS.md
  installCodexTarget(compiled, { codexHome, mode: 'profile' });
  assert.equal(fs.readFileSync(configPath, 'utf8'), userConfig);
  assert.equal(fs.readFileSync(agentsPath, 'utf8'), userAgents);
  const profileTomlPath = path.join(codexHome, `${DEFAULT_CODEX_PROFILE}.config.toml`);
  assert.equal(fs.readFileSync(profileTomlPath, 'utf8'), 'developer_instructions = "HEAD_RULES_ALPHA"\n');

  // 2. agents mode: backs up AGENTS.md on first managed edit, inserts markers, removes profile TOML
  syncCodexTarget(compiled, { codexHome, mode: 'agents' });
  assert.equal(fs.existsSync(profileTomlPath), false);
  const purgeFiles = fs.readdirSync(path.join(codexHome, 'purge-tank'));
  const backups = purgeFiles.filter((f) => f.startsWith('AGENTS.md.bak-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(codexHome, 'purge-tank', backups[0]), 'utf8'), userAgents);

  const agentsAfterInsert = fs.readFileSync(agentsPath, 'utf8');
  assert.ok(agentsAfterInsert.startsWith(userAgents));
  assert.ok(agentsAfterInsert.includes(`${MANAGED_BEGIN}\nHEAD_RULES_ALPHA\n${MANAGED_END}`));

  // 3. both mode: keeps AGENTS.md managed block AND writes profile TOML
  syncCodexTarget({ ...compiled, headText: 'HEAD_RULES_BETA', sha256: 'hash-2' }, { codexHome, mode: 'both' });
  assert.equal(fs.readFileSync(profileTomlPath, 'utf8'), 'developer_instructions = "HEAD_RULES_BETA"\n');
  const agentsBoth = fs.readFileSync(agentsPath, 'utf8');
  assert.ok(agentsBoth.includes('Always keep tests green.'));
  assert.ok(agentsBoth.includes(`${MANAGED_BEGIN}\nHEAD_RULES_BETA\n${MANAGED_END}`));
  assert.equal(agentsBoth.includes('HEAD_RULES_ALPHA'), false);

  // 4. replace mode: strips AGENTS.md cleanly back to user text, sets model_instructions_file
  syncCodexTarget(compiled, { codexHome, mode: 'replace' });
  assert.equal(fs.readFileSync(agentsPath, 'utf8'), userAgents);
  assert.equal(
    fs.readFileSync(profileTomlPath, 'utf8'),
    `model_instructions_file = ${JSON.stringify(path.join(codexHome, 'purge-tank', 'head.md'))}\n`,
  );

  // 5. hooks-only mode: removes profile TOML, keeps AGENTS.md clean
  syncCodexTarget(compiled, { codexHome, mode: 'hooks-only' });
  assert.equal(fs.existsSync(profileTomlPath), false);
  assert.equal(fs.readFileSync(agentsPath, 'utf8'), userAgents);
  assert.equal(fs.readFileSync(configPath, 'utf8'), userConfig);
});

test('codex.mjs: AGENTS.md corrupt markers throw, >32KB warns, pure-managed AGENTS.md deleted on uninstall', (t) => {
  const codexHome = makeTempDir('dshtank-codex-agents-');
  t.after(() => fs.rmSync(codexHome, { recursive: true, force: true }));

  const bigHead = 'A'.repeat(CODEX_AGENTS_MAX_BYTES + 100);
  const res = installCodexTarget(
    { presetId: 'big', presetName: 'Big', headText: bigHead, tailText: '', sha256: 'big1' },
    { codexHome, mode: 'agents' },
  );
  assert.ok(res.warnings.some((w) => w.includes('32768')));

  const agentsPath = path.join(codexHome, 'AGENTS.md');
  assert.equal(fs.existsSync(agentsPath), true);

  // Uninstall when AGENTS.md had ONLY our managed block deletes AGENTS.md cleanly
  uninstallCodexTarget({ codexHome });
  assert.equal(fs.existsSync(agentsPath), false);
  assert.equal(fs.existsSync(path.join(codexHome, 'purge-tank')), false);

  // Corrupt markers refuse modification
  fs.writeFileSync(agentsPath, `hello\n${MANAGED_BEGIN}\nunclosed\n`, 'utf8');
  assert.throws(
    () => installCodexTarget({ presetId: 'x', presetName: 'x', headText: 'H', tailText: '', sha256: 'x' }, { codexHome, mode: 'agents' }),
    (err) => err.code === 'CORRUPT_AGENTS_MARKERS',
  );
});

test('codex.mjs: hooks.json preserves unrelated hooks, preserves hash/script across preset syncs, cleans up on uninstall', (t) => {
  const codexHome = makeTempDir('dshtank-codex-hooks-');
  t.after(() => fs.rmSync(codexHome, { recursive: true, force: true }));

  const hooksJsonPath = path.join(codexHome, 'hooks.json');
  const existingHooks = {
    customMeta: 'keep-me',
    hooks: {
      SessionStart: [
        { matcher: 'startup', hooks: [{ type: 'command', command: 'echo user-start', timeout: 5 }] },
      ],
      Stop: [
        { matcher: '', hooks: [{ type: 'command', command: 'echo user-stop', timeout: 5 }] },
      ],
    },
  };
  fs.writeFileSync(hooksJsonPath, JSON.stringify(existingHooks, null, 2) + '\n', 'utf8');

  installCodexTarget(
    { presetId: 'p1', presetName: 'P1', headText: 'H1', tailText: 'T1', sha256: 's1' },
    { codexHome, mode: 'profile' },
  );

  const hookScriptPath = path.join(codexHome, 'purge-tank', 'codex-hook.mjs');
  const scriptSha1 = sha256File(hookScriptPath);
  const hooksSha1 = sha256File(hooksJsonPath);
  const scriptMtime1 = fs.statSync(hookScriptPath).mtimeMs;
  const hooksMtime1 = fs.statSync(hooksJsonPath).mtimeMs;

  const parsedHooks = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
  assert.equal(parsedHooks.customMeta, 'keep-me');
  assert.equal(parsedHooks.hooks.Stop.length, 1);
  assert.equal(parsedHooks.hooks.SessionStart.length, 2);
  assert.equal(parsedHooks.hooks.UserPromptSubmit.length, 1);

  // Sync with a different preset -> codex-hook.mjs and hooks.json must stay byte-identical (not rewritten!)
  syncCodexTarget(
    { presetId: 'p2', presetName: 'P2', headText: 'H2', tailText: 'T2', sha256: 's2' },
    { codexHome },
  );
  assert.equal(sha256File(hookScriptPath), scriptSha1);
  assert.equal(sha256File(hooksJsonPath), hooksSha1);
  assert.equal(fs.statSync(hookScriptPath).mtimeMs, scriptMtime1);
  assert.equal(fs.statSync(hooksJsonPath).mtimeMs, hooksMtime1);

  // Uninstall removes only our hooks, preserving user's SessionStart, Stop, and customMeta
  uninstallCodexTarget({ codexHome });
  const afterUninstall = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
  assert.deepEqual(afterUninstall, existingHooks);
});

test('codex.mjs: codex-hook.mjs handles UserPromptSubmit, SessionStart, disabled state, and invalid stdin', (t) => {
  const codexHome = makeTempDir('dshtank-codex-hook-exec-');
  t.after(() => fs.rmSync(codexHome, { recursive: true, force: true }));

  const hookScriptPath = path.join(codexHome, 'purge-tank', 'codex-hook.mjs');
  assert.ok(buildCodexHookScript().startsWith('#!/usr/bin/env node\n'));

  // 1. profile + per-turn
  installCodexTarget(
    { presetId: 'p1', presetName: 'P1', headText: 'HEAD_A', tailText: 'TAIL_A', sha256: 's1' },
    { codexHome, mode: 'profile', tailMode: 'per-turn' },
  );
  assert.deepEqual(
    runHook(hookScriptPath, JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' })),
    { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'TAIL_A' } },
  );
  assert.deepEqual(
    runHook(hookScriptPath, JSON.stringify({ hook_event_name: 'SessionStart' })),
    {},
  );

  // 2. hooks-only + per-turn -> SessionStart gets headText only, UserPromptSubmit gets tailText
  syncCodexTarget(
    { presetId: 'p1', presetName: 'P1', headText: 'HEAD_A', tailText: 'TAIL_A', sha256: 's1' },
    { codexHome, mode: 'hooks-only', tailMode: 'per-turn' },
  );
  assert.deepEqual(
    runHook(hookScriptPath, JSON.stringify({ hook_event_name: 'SessionStart' })),
    { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'HEAD_A' } },
  );
  assert.deepEqual(
    runHook(hookScriptPath, JSON.stringify({ hook_event_name: 'UserPromptSubmit' })),
    { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'TAIL_A' } },
  );

  // 3. hooks-only + session-start -> SessionStart joins headText + tailText, UserPromptSubmit returns {}
  syncCodexTarget(
    { presetId: 'p1', presetName: 'P1', headText: 'HEAD_A', tailText: 'TAIL_A', sha256: 's1' },
    { codexHome, mode: 'hooks-only', tailMode: 'session-start' },
  );
  assert.deepEqual(
    runHook(hookScriptPath, JSON.stringify({ hookEventName: 'SessionStart' })),
    { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'HEAD_A\n\nTAIL_A' } },
  );
  assert.deepEqual(
    runHook(hookScriptPath, JSON.stringify({ hook_event_name: 'UserPromptSubmit' })),
    {},
  );

  // 4. enabled: false -> {}
  syncCodexTarget(
    { presetId: 'p1', presetName: 'P1', headText: 'HEAD_A', tailText: 'TAIL_A', sha256: 's1' },
    { codexHome, enabled: false },
  );
  assert.deepEqual(runHook(hookScriptPath, JSON.stringify({ hook_event_name: 'SessionStart' })), {});
  assert.deepEqual(runHook(hookScriptPath, JSON.stringify({ hook_event_name: 'UserPromptSubmit' })), {});

  // 5. Invalid JSON on stdin -> graceful {}
  assert.deepEqual(runHook(hookScriptPath, '{bad json'), {});
});

test('codex.mjs: inspectCodexTarget & verifyCodexTarget (including TOML special chars & live codex CLI if available)', (t) => {
  const codexHome = makeTempDir('dshtank-codex-verify-');
  t.after(() => fs.rmSync(codexHome, { recursive: true, force: true }));

  const trickyHead = '中文规则\n"双引号" 和 \'单引号\'\n反斜杠 \\ 和字面量 \\n\n三引号 """ 与 \'\'\'\n制表符\t与换行';
  const compiled = {
    presetId: 'tricky',
    presetName: 'Tricky TOML',
    headText: trickyHead,
    tailText: 'TAIL_ANCHOR',
    subagentText: '',
    sha256: 'tricky-sha',
  };

  installCodexTarget(compiled, { codexHome, mode: 'both', tailMode: 'per-turn' });

  const info = inspectCodexTarget({ codexHome });
  assert.equal(info.installed, true);
  assert.equal(info.state.presetId, 'tricky');
  assert.equal(info.files.profileConfig.exists, true);
  assert.equal(info.files.agentsMd.hasManagedBlock, true);
  assert.equal(info.files.hooksJson.managedEntryCount, 2);
  assert.equal(info.files.hookScript.executable, true);

  const verifiedOffline = verifyCodexTarget({ codexHome, runLiveCli: false });
  assert.equal(verifiedOffline.ok, true);
  assert.equal(verifiedOffline.liveCliChecked, false);
  assert.equal(verifiedOffline.checks.hookUserPromptSubmit, true);
  assert.equal(verifiedOffline.checks.hookSessionStart, true);

  if (HAS_CODEX_CLI) {
    const verifiedLive = verifyCodexTarget({ codexHome, runLiveCli: true });
    assert.equal(verifiedLive.ok, true, `live verify errors: ${verifiedLive.errors.join('; ')}`);
    assert.equal(verifiedLive.liveCliChecked, true);
    assert.equal(verifiedLive.checks.liveCli, true);

    // Also verify replace mode with live codex CLI
    syncCodexTarget(compiled, { codexHome, mode: 'replace' });
    const verifiedReplace = verifyCodexTarget({ codexHome, runLiveCli: true });
    assert.equal(verifiedReplace.ok, true, `replace verify errors: ${verifiedReplace.errors.join('; ')}`);
    assert.equal(verifiedReplace.checks.liveCli, true);
  }
});
