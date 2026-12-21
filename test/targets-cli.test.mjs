import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const CLI_PATH = path.join(REPO, 'bin', 'dsh-tank.mjs');

function makeTempDir(prefix = 'dshtank-cli-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function runCli(args, envDirs) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: REPO,
    encoding: 'utf8',
    timeout: 15000,
    env: {
      ...process.env,
      DSH_HOME: envDirs.dshHome,
      CODEX_HOME: envDirs.codexHome,
      AGY_CONFIG_DIR: envDirs.agyConfigDir,
      DSH_PURGE_TANK_NO_UPDATE_CHECK: '1',
    },
  });
}

test('CLI end-to-end: dry-run, install, status, verify, preset use --sync, disable/enable, uninstall', (t) => {
  const root = makeTempDir('dshtank-cli-e2e-');
  const envDirs = {
    dshHome: path.join(root, 'dsh'),
    codexHome: path.join(root, 'codex'),
    agyConfigDir: path.join(root, 'agy'),
  };
  fs.mkdirSync(envDirs.dshHome, { recursive: true });
  fs.mkdirSync(envDirs.codexHome, { recursive: true });
  fs.mkdirSync(envDirs.agyConfigDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const registryPath = path.join(envDirs.dshHome, 'dsh-purge-tank', 'targets.json');

  // 1. --dry-run leaves DSH_HOME/targets.json, CODEX_HOME, and AGY_CONFIG_DIR untouched
  const dryInstall = runCli(['target', 'install', 'all', '--preset', 'dev-compact', '--dry-run', '--json'], envDirs);
  assert.equal(dryInstall.status, 0, dryInstall.stderr);
  const dryJson = JSON.parse(dryInstall.stdout);
  assert.equal(dryJson.ok, true);
  assert.equal(dryJson.dryRun, true);
  assert.equal(dryJson.presetId, 'dev-compact');
  assert.equal(fs.existsSync(registryPath), false);
  assert.deepEqual(fs.readdirSync(envDirs.codexHome), []);
  assert.deepEqual(fs.readdirSync(envDirs.agyConfigDir), []);

  // 2. target install all --preset dev-compact
  const installRes = runCli(['target', 'install', 'all', '--preset', 'dev-compact'], envDirs);
  assert.equal(installRes.status, 0, installRes.stderr);
  assert.match(installRes.stdout, /codex, agy/);
  assert.match(installRes.stdout, /dev-compact/);

  const codexStatePath = path.join(envDirs.codexHome, 'purge-tank', 'state.json');
  const codexHookScriptPath = path.join(envDirs.codexHome, 'purge-tank', 'codex-hook.mjs');
  const codexHooksJsonPath = path.join(envDirs.codexHome, 'hooks.json');
  const codexProfilePath = path.join(envDirs.codexHome, 'purge-tank.config.toml');

  const agyPluginDir = path.join(envDirs.agyConfigDir, 'plugins', 'purge-tank');
  const agyPluginJsonPath = path.join(agyPluginDir, 'plugin.json');
  const agyStatePath = path.join(agyPluginDir, 'state.json');
  const agyRulesPath = path.join(agyPluginDir, 'rules', 'AGENTS.md');
  const agyHooksJsonPath = path.join(agyPluginDir, 'hooks.json');
  const agyHookScriptPath = path.join(agyPluginDir, 'hooks', 'inject.mjs');

  for (const f of [
    registryPath,
    codexStatePath,
    codexHookScriptPath,
    codexHooksJsonPath,
    codexProfilePath,
    agyPluginJsonPath,
    agyStatePath,
    agyRulesPath,
    agyHooksJsonPath,
    agyHookScriptPath,
  ]) {
    assert.equal(fs.existsSync(f), true, `Expected file to exist: ${f}`);
  }

  // 3. target verify all --no-live
  const verifyRes = runCli(['target', 'verify', 'all', '--no-live'], envDirs);
  assert.equal(verifyRes.status, 0, verifyRes.stderr || verifyRes.stdout);
  const verifyJson = JSON.parse(verifyRes.stdout);
  assert.equal(verifyJson.ok, true);
  assert.equal(verifyJson.targets.codex.ok, true);
  assert.equal(verifyJson.targets.agy.ok, true);

  // 4. target status
  const statusRes = runCli(['target', 'status'], envDirs);
  assert.equal(statusRes.status, 0, statusRes.stderr);
  const statusJson = JSON.parse(statusRes.stdout);
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.targets.codex.installed, true);
  assert.equal(statusJson.targets.codex.enabled, true);
  assert.equal(statusJson.targets.codex.lastSyncedPresetId, 'dev-compact');
  assert.equal(statusJson.targets.agy.installed, true);
  assert.equal(statusJson.targets.agy.enabled, true);
  assert.equal(statusJson.targets.agy.lastSyncedPresetId, 'dev-compact');

  // 5. preset use full-clean --sync (must NOT rewrite codex-hook.mjs or hooks.json)
  const hookScriptShaBefore = sha256File(codexHookScriptPath);
  const hooksJsonShaBefore = sha256File(codexHooksJsonPath);

  const presetSyncRes = runCli(['preset', 'use', 'full-clean', '--sync'], envDirs);
  assert.equal(presetSyncRes.status, 0, presetSyncRes.stderr);
  assert.match(presetSyncRes.stdout, /Activated modular preset "full-clean"/);
  assert.match(presetSyncRes.stdout, /Synced targets \[codex, agy\] to preset "full-clean"/);

  assert.equal(sha256File(codexHookScriptPath), hookScriptShaBefore);
  assert.equal(sha256File(codexHooksJsonPath), hooksJsonShaBefore);

  const codexStateAfterSync = JSON.parse(fs.readFileSync(codexStatePath, 'utf8'));
  const agyStateAfterSync = JSON.parse(fs.readFileSync(agyStatePath, 'utf8'));
  assert.equal(codexStateAfterSync.presetId, 'full-clean');
  assert.equal(agyStateAfterSync.presetId, 'full-clean');

  // 6. target disable all
  const disableRes = runCli(['target', 'disable', 'all'], envDirs);
  assert.equal(disableRes.status, 0, disableRes.stderr);
  assert.equal(fs.existsSync(agyRulesPath), false);
  assert.equal(JSON.parse(fs.readFileSync(agyPluginJsonPath, 'utf8')).disabled, true);
  assert.equal(fs.readFileSync(codexProfilePath, 'utf8'), '# dsh-purge-tank disabled\n');

  const verifyDisabled = runCli(['target', 'verify', 'all', '--no-live'], envDirs);
  assert.equal(verifyDisabled.status, 0, verifyDisabled.stderr || verifyDisabled.stdout);

  // 7. target enable all
  const enableRes = runCli(['target', 'enable', 'all'], envDirs);
  assert.equal(enableRes.status, 0, enableRes.stderr);
  assert.equal(fs.existsSync(agyRulesPath), true);
  assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(agyPluginJsonPath, 'utf8')), 'disabled'), false);
  assert.match(fs.readFileSync(codexProfilePath, 'utf8'), /^developer_instructions = /);

  // 8. target sync codex --mode agents --tail session-start
  const syncCodex = runCli(['target', 'sync', 'codex', '--mode', 'agents', '--tail', 'session-start'], envDirs);
  assert.equal(syncCodex.status, 0, syncCodex.stderr);
  assert.equal(fs.existsSync(codexProfilePath), false);
  assert.equal(fs.existsSync(path.join(envDirs.codexHome, 'AGENTS.md')), true);
  const verifyCodex = runCli(['target', 'verify', 'codex', '--no-live'], envDirs);
  assert.equal(verifyCodex.status, 0, verifyCodex.stderr || verifyCodex.stdout);

  // 9. target uninstall all --dry-run leaves files intact
  const dryUninstall = runCli(['target', 'uninstall', 'all', '--dry-run'], envDirs);
  assert.equal(dryUninstall.status, 0, dryUninstall.stderr);
  assert.equal(fs.existsSync(codexStatePath), true);
  assert.equal(fs.existsSync(agyPluginJsonPath), true);

  // 10. target uninstall all
  const uninstallRes = runCli(['target', 'uninstall', 'all'], envDirs);
  assert.equal(uninstallRes.status, 0, uninstallRes.stderr);
  assert.equal(fs.existsSync(path.join(envDirs.codexHome, 'purge-tank')), false);
  assert.equal(fs.existsSync(path.join(envDirs.codexHome, 'AGENTS.md')), false);
  assert.equal(fs.existsSync(codexHooksJsonPath), false);
  assert.equal(fs.existsSync(agyPluginDir), false);

  const regAfterUninstall = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  for (const tName of ['codex', 'agy']) {
    assert.equal(regAfterUninstall.targets[tName].installed, false);
    assert.equal(regAfterUninstall.targets[tName].lastSyncedSha256, null);
    assert.equal(regAfterUninstall.targets[tName].lastSyncedPresetId, null);
    assert.equal(regAfterUninstall.targets[tName].lastSyncedAt, null);
  }
});

test('CLI error handling: exit code 1 on invalid args, missing flag values, uninstalled sync/verify', (t) => {
  const root = makeTempDir('dshtank-cli-err-');
  const envDirs = {
    dshHome: path.join(root, 'dsh'),
    codexHome: path.join(root, 'codex'),
    agyConfigDir: path.join(root, 'agy'),
  };
  fs.mkdirSync(envDirs.dshHome, { recursive: true });
  fs.mkdirSync(envDirs.codexHome, { recursive: true });
  fs.mkdirSync(envDirs.agyConfigDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // verify fails with exit 1 when targets are not installed
  const verifyMissing = runCli(['target', 'verify', 'all', '--no-live'], envDirs);
  assert.equal(verifyMissing.status, 1);
  assert.equal(JSON.parse(verifyMissing.stdout).ok, false);

  const verifyCodexMissing = runCli(['target', 'verify', 'codex', '--no-live'], envDirs);
  assert.equal(verifyCodexMissing.status, 1);
  assert.equal(JSON.parse(verifyCodexMissing.stdout).ok, false);

  // sync on uninstalled explicit target fails with exit 1
  const syncUninstalled = runCli(['target', 'sync', 'codex'], envDirs);
  assert.equal(syncUninstalled.status, 1);
  assert.match(syncUninstalled.stderr, /not installed/i);

  // sync on 'all' when nothing is installed skips cleanly with exit 0
  const syncAllSkipped = runCli(['target', 'sync', 'all', '--json'], envDirs);
  assert.equal(syncAllSkipped.status, 0);
  assert.equal(JSON.parse(syncAllSkipped.stdout).skipped, true);

  // invalid target / missing args / invalid flags / missing flag values
  for (const badArgs of [
    ['target', 'install'],
    ['target', 'install', 'bogus'],
    ['target', 'install', 'all', '--preset'],
    ['target', 'install', 'all', '--preset', '--dry-run'],
    ['target', 'install', 'all', '--unknown-flag'],
    ['target', 'install', 'all', '--mode', 'bad-mode'],
    ['target', 'bogus'],
    ['target', 'status', 'codex', 'extra'],
  ]) {
    const res = runCli(badArgs, envDirs);
    assert.equal(res.status, 1, `Expected exit 1 for args: ${badArgs.join(' ')}`);
  }
});
