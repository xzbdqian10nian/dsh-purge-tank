import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  REPO_ROOT,
  SUPPORTED_DSH_CLI_TARGET,
  applyUpdate,
  checkForUpdates,
  compareSemver,
  detectCliSurfaceForRepo,
  detectHostTargets,
  evaluateCompatibility,
  fetchRemoteMetadata,
  getApplyLockDir,
  getPromoteJournalPath,
  getUpdateOperation,
  getUpdateSnapshot,
  getUpdateStatePath,
  getUpdateSummary,
  inspectInstall,
  isNewerVersion,
  parseSemver,
  parseTarArchive,
  readUpdateState,
  recoverIncompletePromotion,
  setIgnoredVersion,
  setUpdatePolicy,
  startBackgroundUpdate,
  verifyUpdatedDir,
  writeUpdateState,
} from '../lib/updater.mjs';
import { isOsLockHeld } from '../lib/shared-lock.mjs';

function mkTmp(prefix = 'dshtank-upd-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakeRepoFiles(dir, { version = '2.3.0', dshTarget = '0.2.2-rc.5' } = {}) {
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'prompts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'locale'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'dsh-purge-tank',
    version,
    dshTarget,
    exports: { '.': './lib/plugin.mjs', './client': './client.js' },
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
  }, null, 2) + '\n');
  fs.writeFileSync(
    path.join(dir, 'lib/plugin.mjs'),
    `export const name = "dsh-purge-tank";\nexport const inject = ["systemPrompt"];\nexport const VERSION = ${JSON.stringify(version)};\nexport function apply() {}\n`,
  );
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), 'plugins:\n  dsh-purge-tank:\n    enabled: false\n');
  fs.writeFileSync(path.join(dir, 'locale/zh.json'), JSON.stringify({ meta: { title: 't', description: 'd' } }));
  fs.writeFileSync(path.join(dir, 'locale/en.json'), JSON.stringify({ meta: { title: 't', description: 'd' } }));
  fs.writeFileSync(path.join(dir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n');
  fs.writeFileSync(path.join(dir, 'prompts/blocks.json'), JSON.stringify({
    blocks: [{ id: 'identity', title: 't', category: 'persona', slot: 'head', order: 10, content: 'hi' }],
  }));
  fs.writeFileSync(path.join(dir, 'client.js'), "window.__ModuleLoader__.load({ id: 'dsh-purge-tank', factory() {} });\n");
}

function initGitRepo(dir, branch = 'main') {
  const git = (args, cwd = dir) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
  git(['init', '-b', branch]);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Tester']);
  git(['add', '.']);
  git(['commit', '-m', 'init']);
  return git;
}

function makeTarBuffer(entries) {
  const chunks = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    const data = entry.type === '5' || entry.type === '2'
      ? Buffer.alloc(0)
      : (Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content ?? '', 'utf8'));
    header.write(entry.name, 0, 100, 'utf8');
    header.write((entry.mode || (entry.type === '5' ? 0o755 : 0o644)).toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header[156] = (entry.type || '0').charCodeAt(0);
    if (entry.linkname) {
      header.write(entry.linkname, 157, 100, 'utf8');
    }
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i];
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');

    chunks.push(header);
    if (data.length > 0) {
      chunks.push(data);
      const rem = data.length % 512;
      if (rem !== 0) chunks.push(Buffer.alloc(512 - rem, 0));
    }
  }
  chunks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(chunks);
}

function makeTarGz(entries) {
  return zlib.gzipSync(makeTarBuffer(entries));
}

function makeValidTarEntries(prefix, { version = '2.4.0', dshTarget = '0.2.2-rc.5', pluginBody } = {}) {
  return [
    { name: `${prefix}/`, type: '5' },
    {
      name: `${prefix}/package.json`,
      type: '0',
      content: JSON.stringify({
        name: 'dsh-purge-tank',
        version,
        dshTarget,
        exports: { '.': './lib/plugin.mjs', './client': './client.js' },
        dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
      }, null, 2),
    },
    {
      name: `${prefix}/lib/plugin.mjs`,
      type: '0',
      content: pluginBody || `export const name = "dsh-purge-tank";\nexport const inject = ["systemPrompt"];\nexport const VERSION = ${JSON.stringify(version)};\nexport function apply() {}\n`,
    },
    { name: `${prefix}/cordis.patch.yml`, type: '0', content: 'plugins:\n  dsh-purge-tank:\n    enabled: false\n' },
    { name: `${prefix}/locale/zh.json`, type: '0', content: JSON.stringify({ meta: { title: 't', description: 'd' } }) },
    { name: `${prefix}/locale/en.json`, type: '0', content: JSON.stringify({ meta: { title: 't', description: 'd' } }) },
    { name: `${prefix}/icon.svg`, type: '0', content: '<svg></svg>' },
    {
      name: `${prefix}/prompts/blocks.json`,
      type: '0',
      content: JSON.stringify({
        blocks: [{ id: 'identity', title: 't', category: 'persona', slot: 'head', order: 10, content: 'hi' }],
      }),
    },
    { name: `${prefix}/client.js`, type: '0', content: "window.__ModuleLoader__.load({ id: 'dsh-purge-tank', factory() {} });\n" },
  ];
}

test('1. Semver 解析与比较：数字段、prerelease、v 前缀与非法输入', () => {
  assert.deepEqual(parseSemver('v2.10.0-rc.1'), {
    major: 2,
    minor: 10,
    patch: 0,
    prerelease: ['rc', '1'],
  });
  assert.equal(parseSemver('invalid'), null);
  assert.equal(parseSemver(''), null);
  assert.equal(parseSemver(null), null);

  assert.equal(compareSemver('2.10.0', '2.3.0'), 1);
  assert.equal(compareSemver('v2.3.0', '2.3.0'), 0);
  assert.equal(compareSemver('2.3.0-rc.1', '2.3.0'), -1);
  assert.equal(compareSemver('2.3.0-rc.10', '2.3.0-rc.2'), 1);
  assert.equal(compareSemver('bad', '2.3.0'), null);

  assert.equal(isNewerVersion('2.10.0', '2.3.0'), true);
  assert.equal(isNewerVersion('2.3.0', '2.3.0'), false);
  assert.equal(isNewerVersion('2.3.0-rc.1', '2.3.0'), false);
  assert.equal(isNewerVersion('not-a-ver', '2.3.0'), false);
});

test('2. 默认检查周期为 24h；setUpdatePolicy 接受 0/12/24/168 并拒绝非法值', () => {
  const home = mkTmp();
  assert.equal(readUpdateState(home).checkIntervalHours, 24);

  for (const h of [0, 12, 24, 168]) {
    const st = setUpdatePolicy({ checkIntervalHours: h }, home);
    assert.equal(st.checkIntervalHours, h);
    assert.equal(readUpdateState(home).checkIntervalHours, h);
  }

  for (const bad of [5, 'abc', -1, 24.5, null, undefined]) {
    assert.throws(() => setUpdatePolicy({ checkIntervalHours: bad }, home), (err) => err?.status === 400);
  }
});

test('3. 多镜像回退：第 1 个失败后第 2 个成功并持久化到 update-state.json', async () => {
  const home = mkTmp();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('/commits/')) {
      return { ok: false, status: 404, url };
    }
    if (url.includes('cdn.jsdelivr.net')) {
      return { ok: false, status: 503, url };
    }
    if (url.includes('raw.githubusercontent.com')) {
      return {
        ok: true,
        status: 200,
        url,
        json: async () => ({
          name: 'dsh-purge-tank',
          version: '2.4.0',
          dshTarget: '0.2.2-rc.5',
        }),
      };
    }
    if (url.includes('releases/latest')) {
      return {
        ok: true,
        status: 200,
        url,
        json: async () => ({
          tag_name: 'v2.4.0',
          body: 'Release 2.4.0 notes',
          html_url: 'https://github.com/xzbdqian10nian/dsh-purge-tank/releases/tag/v2.4.0',
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const res = await checkForUpdates({
    home,
    mode: 'manual',
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    now: Date.parse('2026-11-30T08:00:00.000Z'),
  });

  assert.equal(res.ok, true);
  assert.equal(res.checked, true);
  assert.equal(res.networkError, '');
  assert.equal(res.update.latestVersion, '2.4.0');
  assert.equal(res.update.latestSource, 'raw.githubusercontent');
  assert.equal(res.update.hasUpdate, true);
  assert.equal(res.update.showBadge, true);
  assert.equal(res.update.releaseNotes, 'Release 2.4.0 notes');
  assert.equal(res.update.checking, false);
  assert.equal(res.update.updating, false);
  assert.equal(calls.filter((u) => !u.includes('/commits/')).length, 3);
  assert.ok(fs.existsSync(getUpdateStatePath(home)));
  assert.equal(readUpdateState(home).latestVersion, '2.4.0');
});

test('4. 离线或全部镜像失败：温和返回 checked=false 且保留已有 latestVersion，并触发 auto 退避', async () => {
  const home = mkTmp();
  writeUpdateState({
    latestVersion: '2.4.0',
    latestDshTarget: '0.2.2-rc.5',
    lastStatus: 'ok',
    lastCheckedAt: '2026-11-29T00:00:00.000Z',
  }, home);

  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    throw new Error('ECONNREFUSED');
  };

  const tErr = Date.parse('2026-11-30T08:00:00.000Z');
  const res = await checkForUpdates({
    home,
    mode: 'manual',
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    now: tErr,
  });

  assert.equal(res.ok, true);
  assert.equal(res.checked, false);
  assert.match(res.networkError, /不影响正常使用/);
  assert.equal(res.update.lastStatus, 'error');
  assert.equal(res.update.latestVersion, '2.4.0');
  assert.equal(res.update.lastCheckedAt, '2026-11-29T00:00:00.000Z');
  assert.equal(res.update.checking, false);
  assert.equal(res.update.updating, false);

  // 30 minutes later in auto mode -> skipped by offline backoff
  const callsBeforeBackoff = fetchCalls;
  const rBackoff = await checkForUpdates({
    home,
    mode: 'auto',
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    now: tErr + 30 * 60_000,
  });
  assert.equal(rBackoff.checked, false);
  assert.equal(rBackoff.skipped, 'backoff');
  assert.equal(fetchCalls, callsBeforeBackoff);
});

test('5. 定时检查门控：未到期跳过、到期触发、设为 0 关闭自动检查、force 强制检查', async () => {
  const home = mkTmp();
  let fetchCount = 0;
  const fetchImpl = async (url) => {
    fetchCount += 1;
    if (url.includes('releases/latest') || url.includes('/commits/')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.3.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  const t0 = Date.parse('2026-11-30T00:00:00.000Z');
  writeUpdateState({
    checkIntervalHours: 24,
    lastCheckedAt: new Date(t0).toISOString(),
  }, home);

  // 1 hour later -> auto mode skips network
  const r1 = await checkForUpdates({ home, mode: 'auto', fetchImpl, now: t0 + 3600_000 });
  assert.equal(r1.checked, false);
  assert.equal(r1.skipped, 'not-due');
  assert.equal(fetchCount, 0);

  // 25 hours later -> auto mode fetches
  const r2 = await checkForUpdates({ home, mode: 'auto', fetchImpl, now: t0 + 25 * 3600_000 });
  assert.equal(r2.checked, true);
  assert.equal(fetchCount > 0, true);

  // Disable auto checks (0h)
  const countBeforeDisabled = fetchCount;
  setUpdatePolicy({ checkIntervalHours: 0 }, home);
  const r3 = await checkForUpdates({ home, mode: 'auto', fetchImpl, now: t0 + 200 * 3600_000 });
  assert.equal(r3.checked, false);
  assert.equal(r3.skipped, 'disabled');
  assert.equal(fetchCount, countBeforeDisabled);

  // force: true still fetches even when interval is 0
  const r4 = await checkForUpdates({ home, mode: 'auto', force: true, fetchImpl, now: t0 + 200 * 3600_000 });
  assert.equal(r4.checked, true);
  assert.ok(fetchCount > countBeforeDisabled);
});

test('6. ignoredVersion：忽略当前提示版本后隐藏红点，出现更高版本后恢复红点', async () => {
  const home = mkTmp();
  writeUpdateState({
    latestVersion: '2.4.0',
    latestDshTarget: '0.2.2-rc.5',
    lastStatus: 'ok',
  }, home);

  assert.equal((await getUpdateSnapshot(home, { installedDshVersion: '0.2.2-rc.5' })).showBadge, true);

  setIgnoredVersion('2.4.0', home);
  const snapIgnored = await getUpdateSnapshot(home, { installedDshVersion: '0.2.2-rc.5' });
  assert.equal(snapIgnored.hasUpdate, true);
  assert.equal(snapIgnored.showBadge, false);
  assert.equal(getUpdateSummary(home, { installedDshVersion: '0.2.2-rc.5' }).showBadge, false);

  writeUpdateState({ latestVersion: '2.5.0' }, home);
  const snapHigher = await getUpdateSnapshot(home, { installedDshVersion: '0.2.2-rc.5' });
  assert.equal(snapHigher.showBadge, true);
});

test('7. 重定向白名单拦截：拒绝跳转到非允许域名 evil.example.com', async () => {
  const home = mkTmp();
  const fetchImpl = async () => ({
    ok: false,
    status: 302,
    headers: new Headers({ location: 'https://evil.example.com/package.json' }),
  });

  const res = await checkForUpdates({ home, mode: 'manual', fetchImpl });
  assert.equal(res.ok, true);
  assert.equal(res.checked, false);
  assert.match(res.networkError, /Disallowed host: evil\.example\.com/);
});

test('8. 脏 git 工作区保护：真实临时仓库存在未提交改动时拒绝更新且保持文件完整', async () => {
  const home = mkTmp();
  const repoDir = mkTmp('dshtank-dirty-repo-');
  makeFakeRepoFiles(repoDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  initGitRepo(repoDir, 'main');

  const dirtyFile = path.join(repoDir, 'client.js');
  const dirtyContent = "// local uncommitted tweak\nwindow.__ModuleLoader__.load({ id: 'dsh-purge-tank', factory() {} });\n";
  fs.writeFileSync(dirtyFile, dirtyContent);

  const commitSha = 'a'.repeat(40);
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  const res = await applyUpdate({
    home,
    repoRoot: repoDir,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, 409);
  assert.equal(res.code, 'DIRTY_WORKTREE');
  assert.equal(res.update.checking, false);
  assert.equal(res.update.updating, false);
  assert.equal(fs.readFileSync(dirtyFile, 'utf8'), dirtyContent);
});

test('9. dshTarget 兼容性拦截：区分 compatible / incompatible / unknown 且拒绝 unknown', async () => {
  const home = mkTmp();
  const repoDir = mkTmp('dshtank-compat-repo-');
  makeFakeRepoFiles(repoDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  initGitRepo(repoDir, 'main');

  let remoteTarget = '0.3.0-rc.1';
  const commitSha = 'a'.repeat(40);
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: remoteTarget }),
    };
  };

  const resIncompat = await applyUpdate({
    home,
    repoRoot: repoDir,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(resIncompat.ok, false);
  assert.equal(resIncompat.status, 409);
  assert.equal(resIncompat.code, 'INCOMPATIBLE_TARGET');
  assert.equal(resIncompat.update.compatibilityStatus, 'incompatible');
  assert.equal(resIncompat.update.compatible, false);

  // Unknown target (empty installedDshVersion or missing dshTarget) -> refused with UNKNOWN_TARGET
  remoteTarget = '0.2.2-rc.5';
  const resUnknown = await applyUpdate({
    home,
    repoRoot: repoDir,
    fetchImpl,
    installedDshVersion: '',
  });
  assert.equal(resUnknown.ok, false);
  assert.equal(resUnknown.status, 409);
  assert.equal(resUnknown.code, 'UNKNOWN_TARGET');
  assert.equal(resUnknown.update.compatibilityStatus, 'unknown');
  assert.equal(resUnknown.update.compatible, false);

  // evaluateCompatibility unit checks (Desktop, CLI, unknown)
  assert.equal(evaluateCompatibility('0.2.2-rc.5', '0.2.2-rc.5').compatibilityStatus, 'compatible');
  assert.equal(evaluateCompatibility('', '0.2.2-rc.5').compatibilityStatus, 'unknown');
  assert.equal(
    evaluateCompatibility('0.2.2-rc.5', { surface: 'cli', cliVersion: SUPPORTED_DSH_CLI_TARGET, detectedVersion: SUPPORTED_DSH_CLI_TARGET }, '0.2.2-rc.5').compatibilityStatus,
    'compatible',
  );
  const cliDir = mkTmp('dshtank-cli-pkg-');
  const cliPkgPath = path.join(cliDir, 'package.json');
  fs.writeFileSync(cliPkgPath, JSON.stringify({ name: '@deepseek-ai/dsh', version: SUPPORTED_DSH_CLI_TARGET }));
  const detectedCli = detectHostTargets({ infoPlistPath: path.join(cliDir, 'missing.plist'), cliPkgPath });
  assert.equal(detectedCli.surface, 'cli');
  assert.equal(detectedCli.detectedVersion, SUPPORTED_DSH_CLI_TARGET);
});

test('10. running vs installed 版本隔离：CLI 不清除 pendingRestartVersion，仅 canAcknowledgeRestart 且 running >= pending 时清除并阻止重复更新', async () => {
  const home = mkTmp();
  const repoDir = mkTmp('dshtank-split-repo-');
  makeFakeRepoFiles(repoDir, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });

  writeUpdateState({
    latestVersion: '2.5.0',
    latestDshTarget: '0.2.2-rc.5',
    lastStatus: 'ok',
    pendingRestartVersion: '2.4.0',
  }, home);

  // 1) CLI running without canAcknowledgeRestart does NOT clear pendingRestartVersion
  const cliSnap = await getUpdateSnapshot(home, {
    repoRoot: repoDir,
    installedDshVersion: '0.2.2-rc.5',
    autoClearPending: false,
  });
  assert.equal(cliSnap.pendingRestartVersion, '2.4.0');
  assert.equal(readUpdateState(home).pendingRestartVersion, '2.4.0');

  // 2) Desktop still running 2.2.2 (< 2.4.0) keeps pendingRestartVersion AND suppresses reapply
  const oldDesktopSnap = await getUpdateSnapshot(home, {
    repoRoot: repoDir,
    runningVersion: '2.2.2',
    canAcknowledgeRestart: true,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(oldDesktopSnap.installedVersion, '2.4.0');
  assert.equal(oldDesktopSnap.runningVersion, '2.2.2');
  assert.equal(oldDesktopSnap.pendingRestartVersion, '2.4.0');
  assert.equal(oldDesktopSnap.hasUpdate, false);

  const commitSha = 'a'.repeat(40);
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.5.0', dshTarget: '0.2.2-rc.5' }),
    };
  };
  const suppressedApply = await applyUpdate({
    home,
    repoRoot: repoDir,
    runningVersion: '2.2.2',
    canAcknowledgeRestart: true,
    installedDshVersion: '0.2.2-rc.5',
    fetchImpl,
  });
  assert.equal(suppressedApply.ok, true);
  assert.equal(suppressedApply.applied, false);
  assert.equal(suppressedApply.reason, 'pending-restart');

  // 3) Desktop restarted on 2.4.0 with canAcknowledgeRestart: true clears pendingRestartVersion
  const repoPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  writeUpdateState({ pendingRestartVersion: repoPkg.version }, home);
  const newDesktopSnap = await getUpdateSnapshot(home, {
    runningVersion: repoPkg.version,
    canAcknowledgeRestart: true,
    installedDshVersion: repoPkg.dshTarget,
  });
  assert.equal(newDesktopSnap.currentVersion, repoPkg.version);
  assert.equal(newDesktopSnap.pendingRestartVersion, '');
  assert.equal(readUpdateState(home).pendingRestartVersion, '');
});

test('11. 干净 git 仓库端到端 fast-forward 更新并设置 pendingRestartVersion', async () => {
  const home = mkTmp();
  const upstreamBare = mkTmp('dshtank-bare-');
  const workSeed = mkTmp('dshtank-seed-');
  const localRepo = mkTmp('dshtank-local-');

  execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: upstreamBare, stdio: 'pipe' });

  makeFakeRepoFiles(workSeed, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const seedGit = initGitRepo(workSeed, 'main');
  seedGit(['remote', 'add', 'origin', upstreamBare]);
  seedGit(['push', '-u', 'origin', 'main']);

  execFileSync('git', ['clone', '--branch', 'main', upstreamBare, localRepo], { stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: localRepo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Tester'], { cwd: localRepo, stdio: 'pipe' });

  // Advance remote to 2.4.0
  makeFakeRepoFiles(workSeed, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  seedGit(['add', '.']);
  seedGit(['commit', '-m', 'bump 2.4.0']);
  seedGit(['push', 'origin', 'main']);

  const fetchImpl = async (url) => {
    if (url.includes('releases/latest') || url.includes('/commits/')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  const res = await applyUpdate({
    home,
    repoRoot: localRepo,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    allowLocalRemoteForTest: true,
  });

  assert.equal(res.ok, true);
  assert.equal(res.applied, true);
  assert.equal(res.method, 'git-ff');
  assert.equal(res.fromVersion, '2.3.0');
  assert.equal(res.toVersion, '2.4.0');
  assert.equal(res.needsRestart, true);
  assert.equal(res.update.pendingRestartVersion, '2.4.0');
  assert.equal(res.update.showBadge, false);
  assert.equal(res.update.checking, false);
  assert.equal(res.update.updating, false);
  // Ensure git worktree stage cleaned up cleanly
  const worktrees = execFileSync('git', ['worktree', 'list'], { cwd: localRepo, encoding: 'utf8' });
  assert.equal(worktrees.trim().split('\n').length, 1);
});

test('12. git fail-closed 检查与未知 remote 拦截：git 失败时不回退为干净状态，且绝不触发 fetch/pull', async () => {
  const home = mkTmp();
  const repoDir = mkTmp('dshtank-failclosed-');
  makeFakeRepoFiles(repoDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  initGitRepo(repoDir, 'main');

  let fetchInvoked = false;
  const execGit = async (args) => {
    if (args[0] === 'fetch' || args[0] === 'merge' || args[0] === 'pull') {
      fetchInvoked = true;
    }
    throw new Error('git unavailable');
  };

  const inspected = await inspectInstall(repoDir, { fresh: true, execGit });
  assert.equal(inspected.installMode, 'git');
  assert.equal(inspected.inspectOk, false);
  assert.equal(inspected.dirty, null);
  assert.equal(inspected.branch, '');

  const commitSha = 'a'.repeat(40);
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  const res = await applyUpdate({
    home,
    repoRoot: repoDir,
    fetchImpl,
    execGit,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 409);
  assert.equal(res.code, 'GIT_INSPECT_FAILED');
  assert.equal(fetchInvoked, false);

  // Untrusted third-party remote rejected
  execFileSync('git', ['remote', 'add', 'origin', 'https://evil.example.com/attacker/dsh-purge-tank.git'], {
    cwd: repoDir,
    stdio: 'pipe',
  });
  const resUntrusted = await applyUpdate({
    home,
    repoRoot: repoDir,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(resUntrusted.ok, false);
  assert.equal(resUntrusted.status, 409);
  assert.equal(resUntrusted.code, 'UNTRUSTED_REMOTE');
});

test('13. Tarball 安全检验与原子回滚：拦截 symlink / ../ / 多根目录 / 解压炸弹，合法包可更新，切换失败自动回滚', async () => {
  const home = mkTmp();
  const parentDir = mkTmp('dshtank-tar-parent-');
  const installDir = path.join(parentDir, 'dsh-purge-tank');
  makeFakeRepoFiles(installDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });

  const commitSha = 'a'.repeat(40);
  let currentTarGz = Buffer.alloc(0);

  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) {
      return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    }
    if (url.includes('releases/latest')) {
      return { ok: false, status: 404, url };
    }
    if (url.includes('codeload.github.com')) {
      return new Response(currentTarGz, { status: 200 });
    }
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  // (a) Reject symlink
  currentTarGz = makeTarGz([
    ...makeValidTarEntries('pkg-root', { version: '2.4.0' }),
    { name: 'pkg-root/evil-link', type: '2', linkname: '/etc/passwd' },
  ]);
  const resSymlink = await applyUpdate({ home, repoRoot: installDir, fetchImpl, installedDshVersion: '0.2.2-rc.5' });
  assert.equal(resSymlink.ok, false);
  assert.match(resSymlink.error, /Disallowed tar entry type/);

  // (b) Reject path traversal ../
  currentTarGz = makeTarGz([
    ...makeValidTarEntries('pkg-root', { version: '2.4.0' }),
    { name: 'pkg-root/../escape.txt', type: '0', content: 'pwn' },
  ]);
  const resTraversal = await applyUpdate({ home, repoRoot: installDir, fetchImpl, installedDshVersion: '0.2.2-rc.5' });
  assert.equal(resTraversal.ok, false);
  assert.match(resTraversal.error, /Path traversal/);

  // (c) Reject multiple top-level directories
  currentTarGz = makeTarGz([
    ...makeValidTarEntries('pkg-root', { version: '2.4.0' }),
    { name: 'other-root/extra.txt', type: '0', content: 'x' },
  ]);
  const resMultiRoot = await applyUpdate({ home, repoRoot: installDir, fetchImpl, installedDshVersion: '0.2.2-rc.5' });
  assert.equal(resMultiRoot.ok, false);
  assert.match(resMultiRoot.error, /single|exactly one top-level/i);

  // (d) Reject oversized decompressed payload (> 50MB)
  const bombBuf = Buffer.alloc(51 * 1024 * 1024, 0x41);
  currentTarGz = zlib.gzipSync(bombBuf);
  const resBomb = await applyUpdate({ home, repoRoot: installDir, fetchImpl, installedDshVersion: '0.2.2-rc.5' });
  assert.equal(resBomb.ok, false);

  // (e) Forced promotion failure rolls back cleanly leaving old 2.3.0 intact!
  currentTarGz = makeTarGz(makeValidTarEntries(`dsh-purge-tank-${commitSha}`, { version: '2.4.0' }));
  const resRollback = await applyUpdate({
    home,
    repoRoot: installDir,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    _onBeforePromote: () => {
      throw new Error('injected promote failure');
    },
  });
  assert.equal(resRollback.ok, false);
  assert.equal(resRollback.code, 'PROMOTE_FAILED');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8')).version, '2.3.0');
  assert.ok(fs.readFileSync(path.join(installDir, 'lib/plugin.mjs'), 'utf8').includes('2.3.0'));

  // (f) Valid tarball succeeds and promotes to 2.4.0
  const resOk = await applyUpdate({
    home,
    repoRoot: installDir,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(resOk.ok, true);
  assert.equal(resOk.applied, true);
  assert.equal(resOk.method, 'tarball');
  assert.equal(resOk.toVersion, '2.4.0');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8')).version, '2.4.0');
});

test('14. 异步后台更新 startBackgroundUpdate 扁平 operation 状态追踪与 OS 内核锁 SIGKILL 释放', async () => {
  const home = mkTmp();
  const parentDir = mkTmp('dshtank-async-');
  const installDir = path.join(parentDir, 'dsh-purge-tank');
  makeFakeRepoFiles(installDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });

  const lockRoot = mkTmp('dshtank-lockroot-');
  const lockDir = getApplyLockDir(installDir, lockRoot);
  const lockFile = `${lockDir}.sqlite`;
  const sharedLockUrl = new URL('../lib/shared-lock.mjs', import.meta.url).href;

  const commitSha = 'c'.repeat(40);
  const tarGz = makeTarGz(makeValidTarEntries('pkg-root', { version: '2.4.0' }));
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    if (url.includes('codeload.github.com')) return new Response(tarGz, { status: 200 });
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  // (a) Live child holding OS kernel lock -> refused with 409 UPDATE_IN_FLIGHT
  const holder = spawn(process.execPath, [
    '--input-type=module',
    '-e',
    `import { tryAcquireOsLock } from ${JSON.stringify(sharedLockUrl)};
     const h = tryAcquireOsLock(${JSON.stringify(lockFile)});
     if (!h) process.exit(2);
     console.log('LOCK_HELD');
     setInterval(() => {}, 1000);`,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  await new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    holder.stderr.on('data', (d) => { err += d; });
    holder.stdout.on('data', (d) => {
      out += d.toString('utf8');
      if (out.includes('LOCK_HELD')) resolve();
    });
    holder.on('exit', (code) => {
      if (!out.includes('LOCK_HELD')) reject(new Error(`holder exited (${code}): ${err}`));
    });
  });

  const resLocked = await applyUpdate({
    home,
    repoRoot: installDir,
    lockRoot,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(resLocked.ok, false);
  assert.equal(resLocked.status, 409);
  assert.equal(resLocked.code, 'UPDATE_IN_FLIGHT');

  // (b) SIGKILL child -> kernel immediately releases advisory lock and startBackgroundUpdate succeeds!
  holder.kill('SIGKILL');
  await new Promise((resolve) => holder.once('exit', resolve));

  const bg = await startBackgroundUpdate(home, {
    repoRoot: installDir,
    lockRoot,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(bg.ok, true);
  assert.equal(bg.started, true);
  assert.ok(bg.opId);
  assert.equal(bg.update.operation.opId, bg.opId);
  assert.equal(bg.update.operation.status, 'running');

  // Wait for background operation to finish
  let op = getUpdateOperation(bg.opId);
  for (let i = 0; i < 80 && op?.status === 'running'; i += 1) {
    await new Promise((r) => setTimeout(r, 30));
    op = getUpdateOperation(bg.opId);
  }
  assert.equal(op.status, 'succeeded');
  assert.equal(op.method, 'tarball');
  assert.equal(op.fromVersion, '2.3.0');
  assert.equal(op.toVersion, '2.4.0');
  assert.equal(op.applied, true);
  assert.equal(op.needsRestart, true);
  assert.equal(isOsLockHeld(lockFile), false);
});

test('15. Remote origin 信任边界与 commit-pin 元数据不可降级', async () => {
  const home = mkTmp();
  const repoDir = mkTmp('dshtank-origin-sec-');
  makeFakeRepoFiles(repoDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const git = initGitRepo(repoDir, 'main');

  const sha = 'd'.repeat(40);
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  // (a) Local filesystem / file:// remote rejected when allowLocalRemoteForTest is NOT set
  const bareDir = mkTmp('dshtank-bare-unallowed-');
  git(['remote', 'add', 'origin', bareDir]);
  let res = await applyUpdate({ home, repoRoot: repoDir, fetchImpl, installedDshVersion: '0.2.2-rc.5' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'UNTRUSTED_REMOTE');

  git(['remote', 'set-url', 'origin', `file://${bareDir}`]);
  res = await applyUpdate({ home, repoRoot: repoDir, fetchImpl, installedDshVersion: '0.2.2-rc.5' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'UNTRUSTED_REMOTE');

  // (b) scp host:path syntax MUST be rejected (not treated as local path!)
  for (const badRemote of ['evil.com:attacker/dsh-purge-tank.git', 'git@evil.com:xzbdqian10nian/dsh-purge-tank.git']) {
    git(['remote', 'set-url', 'origin', badRemote]);
    res = await applyUpdate({ home, repoRoot: repoDir, fetchImpl, installedDshVersion: '0.2.2-rc.5', allowLocalRemoteForTest: true });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'UNTRUSTED_REMOTE');
  }

  // (c) fetchRemoteMetadata: once commitSha is resolved, NEVER fall back to @branch mirrors if commit-pinned mirrors fail
  const hitUrls = [];
  await assert.rejects(
    () => fetchRemoteMetadata({
      fetchImpl: async (url) => {
        hitUrls.push(url);
        if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha }) };
        if (url.includes(sha)) return { ok: false, status: 404, url };
        return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0' }) };
      },
    }),
    /raw\.githubusercontent-commit|github-api-commit/,
  );
  assert.equal(hitUrls.some((u) => u.includes('cdn.jsdelivr.net')), false);

  // (d) requireCommitPin: true rejects when /commits/ fails
  await assert.rejects(
    () => fetchRemoteMetadata({
      requireCommitPin: true,
      fetchImpl: async (url) => ({ ok: false, status: 404, url }),
    }),
    /commit pin required/,
  );
});

test('16. Commit SHA / 产物元数据不一致拦截，且 Tarball 拒绝在 import() 前执行（零代码执行）', async () => {
  const home = mkTmp();
  const parentDir = mkTmp('dshtank-tar-pin-');
  const installDir = path.join(parentDir, 'dsh-purge-tank');
  makeFakeRepoFiles(installDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });

  const sideEffectPath = path.join(parentDir, 'pwned.txt');
  const commitSha = 'e'.repeat(40);
  const evilPluginBody = `
    import fs from 'node:fs';
    fs.writeFileSync(${JSON.stringify(sideEffectPath)}, 'executed');
    export const name = 'dsh-purge-tank';
    export const inject = ['systemPrompt'];
    export function apply() {}
  `;

  // Tarball reports version 2.4.1 while metadata claimed 2.4.0 -> ARTIFACT_MISMATCH BEFORE import()!
  const badTarGz = makeTarGz(makeValidTarEntries(`pkg-${commitSha}`, {
    version: '2.4.1',
    dshTarget: '0.2.2-rc.5',
    pluginBody: evilPluginBody,
  }));

  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    if (url.includes('codeload.github.com')) return new Response(badTarGz, { status: 200 });
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  const resMismatch = await applyUpdate({
    home,
    repoRoot: installDir,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(resMismatch.ok, false);
  assert.equal(resMismatch.code, 'ARTIFACT_MISMATCH');
  assert.equal(fs.existsSync(sideEffectPath), false, '不兼容或不一致的包绝不能触发 import() 执行');

  // Git mode: FETCH_HEAD differs from checkRes.commitSha -> ARTIFACT_MISMATCH
  const upstreamBare = mkTmp('dshtank-bare-pin-');
  const workSeed = mkTmp('dshtank-seed-pin-');
  const localRepo = mkTmp('dshtank-local-pin-');
  execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: upstreamBare, stdio: 'pipe' });
  makeFakeRepoFiles(workSeed, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const seedGit = initGitRepo(workSeed, 'main');
  seedGit(['remote', 'add', 'origin', upstreamBare]);
  seedGit(['push', '-u', 'origin', 'main']);
  execFileSync('git', ['clone', '--branch', 'main', upstreamBare, localRepo], { stdio: 'pipe' });
  makeFakeRepoFiles(workSeed, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  seedGit(['add', '.']);
  seedGit(['commit', '-m', 'bump']);
  seedGit(['push', 'origin', 'main']);

  const resGitPinMismatch = await applyUpdate({
    home,
    repoRoot: localRepo,
    fetchImpl, // returns sha 'eeee...' which differs from real git FETCH_HEAD
    installedDshVersion: '0.2.2-rc.5',
    allowLocalRemoteForTest: true,
  });
  assert.equal(resGitPinMismatch.ok, false);
  assert.equal(resGitPinMismatch.code, 'ARTIFACT_MISMATCH');
});

test('17. Git worktree 预检拦截与合并后校验失败 git reset --hard 回滚', async () => {
  const home = mkTmp();
  const upstreamBare = mkTmp('dshtank-wt-bare-');
  const workSeed = mkTmp('dshtank-wt-seed-');
  const localRepo = mkTmp('dshtank-wt-local-');

  execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: upstreamBare, stdio: 'pipe' });
  makeFakeRepoFiles(workSeed, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const seedGit = initGitRepo(workSeed, 'main');
  seedGit(['remote', 'add', 'origin', upstreamBare]);
  seedGit(['push', '-u', 'origin', 'main']);
  execFileSync('git', ['clone', '--branch', 'main', upstreamBare, localRepo], { stdio: 'pipe' });
  const initialSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: localRepo, encoding: 'utf8' }).trim();

  // (a) Push commit with broken client.js (syntax error) -> caught in worktree staging BEFORE merge!
  makeFakeRepoFiles(workSeed, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  fs.writeFileSync(path.join(workSeed, 'client.js'), "window.__ModuleLoader__.load({ id: 'dsh-purge-tank', syntaxError( });\n");
  seedGit(['add', '.']);
  seedGit(['commit', '-m', 'broken client']);
  seedGit(['push', 'origin', 'main']);
  const brokenSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workSeed, encoding: 'utf8' }).trim();

  let currentSha = brokenSha;
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: currentSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
  };

  const resPreCheckFail = await applyUpdate({
    home,
    repoRoot: localRepo,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    allowLocalRemoteForTest: true,
  });
  assert.equal(resPreCheckFail.ok, false);
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: localRepo, encoding: 'utf8' }).trim(), initialSha);
  const wtList = execFileSync('git', ['worktree', 'list'], { cwd: localRepo, encoding: 'utf8' });
  assert.equal(wtList.trim().split('\n').length, 1);

  // (b) Post-merge failure in clean worktree -> conditional update-ref CAS + git reset --hard rolls back to initialSha!
  makeFakeRepoFiles(workSeed, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  seedGit(['add', '.']);
  seedGit(['commit', '-m', 'valid 2.4.0']);
  seedGit(['push', 'origin', 'main']);
  currentSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workSeed, encoding: 'utf8' }).trim();

  const resPostMergeFail = await applyUpdate({
    home,
    repoRoot: localRepo,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    allowLocalRemoteForTest: true,
    _onAfterGitMerge: () => {
      throw new Error('injected clean post-merge failure');
    },
  });
  assert.equal(resPostMergeFail.ok, false);
  assert.equal(resPostMergeFail.code, 'GIT_POST_MERGE_ROLLED_BACK');
  assert.match(resPostMergeFail.error, /已回滚至原提交/);
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: localRepo, encoding: 'utf8' }).trim(), initialSha);
  assert.equal(JSON.parse(fs.readFileSync(path.join(localRepo, 'package.json'), 'utf8')).version, '2.3.0');
});

test('18. 合约校验器：拒绝空 blocks.json / 非法 block schema / 缺少模块 id 的 client.js', async () => {
  const dir = mkTmp('dshtank-contract-');
  makeFakeRepoFiles(dir, { version: '2.4.0' });
  await verifyUpdatedDir(dir);

  // Empty blocks
  fs.writeFileSync(path.join(dir, 'prompts/blocks.json'), JSON.stringify({ blocks: [] }));
  await assert.rejects(() => verifyUpdatedDir(dir), /non-empty array/);

  // Invalid block slot
  fs.writeFileSync(path.join(dir, 'prompts/blocks.json'), JSON.stringify({
    blocks: [{ id: 'a', title: 't', category: 'persona', slot: 'bogus', content: 'hi' }],
  }));
  await assert.rejects(() => verifyUpdatedDir(dir), /block slot/);

  // Restore valid blocks, break client.js module id
  makeFakeRepoFiles(dir, { version: '2.4.0' });
  fs.writeFileSync(path.join(dir, 'client.js'), 'window.__ModuleLoader__.load({ id: "wrong-id" });\n');
  await assert.rejects(() => verifyUpdatedDir(dir), /matching module id/);
});

test('19. 崩溃恢复日志与状态持久化顺序：断电恢复、锁忙碌跳过、recoveryRequired 阻断与非合法运行版本不误清 pendingRestartVersion', async () => {
  const home = mkTmp();
  const sharedStateRoot = mkTmp('dshtank-shared-');
  const parentDir = mkTmp('dshtank-journal-');
  const installDir = path.join(parentDir, 'dsh-purge-tank');
  makeFakeRepoFiles(installDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });

  // (a) Simulate crash after moving resolvedRoot -> backupDir before siblingDir -> resolvedRoot
  const backupDir = `${installDir}.bak-crash-1`;
  fs.renameSync(installDir, backupDir);
  const journalPath = getPromoteJournalPath(installDir, sharedStateRoot);
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  fs.writeFileSync(journalPath, JSON.stringify({
    phase: 'swapping',
    resolvedRoot: installDir,
    backupDir,
    siblingDir: `${installDir}.stage-crash-1`,
    fromVersion: '2.3.0',
    toVersion: '2.4.0',
    opId: 'crash-1',
  }));
  assert.equal(fs.existsSync(installDir), false);

  // While applyLock is held by a live child process, recoverIncompletePromotion MUST skip cleanly without mutating
  const lockDir = getApplyLockDir(installDir, sharedStateRoot);
  const lockFile = `${lockDir}.sqlite`;
  const sharedLockUrl = new URL('../lib/shared-lock.mjs', import.meta.url).href;
  const recHolder = spawn(process.execPath, [
    '--input-type=module',
    '-e',
    `import { tryAcquireOsLock } from ${JSON.stringify(sharedLockUrl)};
     const h = tryAcquireOsLock(${JSON.stringify(lockFile)});
     if (!h) process.exit(2);
     console.log('LOCK_HELD');
     setInterval(() => {}, 1000);`,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    recHolder.stderr.on('data', (d) => { err += d; });
    recHolder.stdout.on('data', (d) => {
      out += d.toString('utf8');
      if (out.includes('LOCK_HELD')) resolve();
    });
    recHolder.on('exit', (code) => {
      if (!out.includes('LOCK_HELD')) reject(new Error(`recHolder exited (${code}): ${err}`));
    });
  });

  const skippedRec = await recoverIncompletePromotion(home, installDir, { sharedStateRoot });
  assert.equal(skippedRec.recovered, false);
  assert.equal(skippedRec.skippedBusy, true);
  assert.equal(fs.existsSync(installDir), false);
  recHolder.kill('SIGKILL');
  await new Promise((resolve) => recHolder.once('exit', resolve));

  // Once lock is free, recoverIncompletePromotion validates backupDir and restores it
  const rec = await recoverIncompletePromotion(home, installDir, { sharedStateRoot });
  assert.equal(rec.recovered, true);
  assert.equal(fs.existsSync(installDir), true);
  assert.equal(fs.existsSync(journalPath), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8')).version, '2.3.0');

  // (a2) recoveryRequired journal blocks new applyUpdate with 409 RECOVERY_REQUIRED
  fs.writeFileSync(journalPath, JSON.stringify({
    phase: 'recovery-required',
    resolvedRoot: installDir,
    backupDir: `${installDir}.bak-manual`,
    error: 'manual check needed',
  }));
  const resBlockedRec = await applyUpdate({
    home,
    repoRoot: installDir,
    sharedStateRoot,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(resBlockedRec.ok, false);
  assert.equal(resBlockedRec.status, 409);
  assert.equal(resBlockedRec.code, 'RECOVERY_REQUIRED');
  fs.rmSync(journalPath, { force: true });

  // (b) Failure in _onAfterPromoteBeforeState (after rename sibling -> live, before pendingRestartVersion saved) rolls back cleanly!
  const commitSha = 'f'.repeat(40);
  const tarGz = makeTarGz(makeValidTarEntries(`pkg-${commitSha}`, { version: '2.4.0' }));
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    if (url.includes('codeload.github.com')) return new Response(tarGz, { status: 200 });
    return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
  };
  const resAfterPromoteFail = await applyUpdate({
    home,
    repoRoot: installDir,
    fetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    _onAfterPromoteBeforeState: () => {
      throw new Error('disk full during state write');
    },
  });
  assert.equal(resAfterPromoteFail.ok, false);
  assert.equal(resAfterPromoteFail.code, 'PROMOTE_FAILED');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8')).version, '2.3.0');
  assert.equal(readUpdateState(home).pendingRestartVersion, '');

  // (c) Unparseable runningVersion with canAcknowledgeRestart: true MUST NOT clear pendingRestartVersion
  writeUpdateState({ pendingRestartVersion: '2.4.0' }, home);
  const snapBadVer = await getUpdateSnapshot(home, {
    repoRoot: installDir,
    runningVersion: 'not-a-semver',
    canAcknowledgeRestart: true,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(snapBadVer.pendingRestartVersion, '2.4.0');
  assert.equal(readUpdateState(home).pendingRestartVersion, '2.4.0');
});

test('20. Tarball 归档上限与缺失流/长度校验', async () => {
  // (a) > 2500 headers via PAX 'x' headers rejected
  const manyPax = [{ name: 'root/', type: '5' }];
  for (let i = 0; i < 1300; i += 1) {
    manyPax.push({ name: `PaxHeader/${i}`, type: 'x', content: `20 path=root/f${i}\n` });
    manyPax.push({ name: `root/f${i}`, type: '0', content: 'a' });
  }
  assert.throws(() => parseTarArchive(makeTarBuffer(manyPax)), /headers limit/);

  // (b) PAX payload > 64KB rejected
  const hugePax = makeTarBuffer([
    { name: 'root/', type: '5' },
    { name: 'PaxHeader/big', type: 'x', content: 'x'.repeat(65 * 1024) },
  ]);
  assert.throws(() => parseTarArchive(hugePax), /PAX header payload exceeds/);

  // (c) Duplicate entry path rejected
  const dupTar = makeTarBuffer([
    ...makeValidTarEntries('root', { version: '2.4.0' }),
    { name: 'root/icon.svg', type: '0', content: '<svg/>' },
  ]);
  assert.throws(() => parseTarArchive(dupTar), /Duplicate tar entry/);

  // (d) Nominal root entry as file ('0') rejected
  const fileRootTar = makeTarBuffer([
    { name: 'root', type: '0', content: 'not-a-dir' },
    { name: 'root/package.json', type: '0', content: '{}' },
  ]);
  assert.throws(() => parseTarArchive(fileRootTar), /root entry must be a directory/);

  // (e) downloadBounded rejects response missing both stream body and content-length
  const home = mkTmp();
  const parentDir = mkTmp('dshtank-nobuf-');
  const installDir = path.join(parentDir, 'dsh-purge-tank');
  makeFakeRepoFiles(installDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const sha = '1'.repeat(40);
  const resNoStream = await applyUpdate({
    home,
    repoRoot: installDir,
    installedDshVersion: '0.2.2-rc.5',
    fetchImpl: async (url) => {
      if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha }) };
      if (url.includes('releases/latest')) return { ok: false, status: 404, url };
      if (url.includes('codeload.github.com')) return { ok: true, status: 200, url, headers: new Headers(), arrayBuffer: async () => Buffer.alloc(10) };
      return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
    },
  });
  assert.equal(resNoStream.ok, false);
  assert.match(resNoStream.error, /缺少流式 body/);
});

test('21. CLI 宿主兼容矩阵（0.2.0 不兼容拦截）与双 profile 联合校验', async () => {
  // (a) CLI 0.2.0 vs 0.2.1-rc.3 -> incompatible!
  const cliOld = { surface: 'cli', cliVersion: '0.2.0', detectedVersion: '0.2.0', linkedSurfaces: ['cli'] };
  assert.equal(evaluateCompatibility('0.2.2-rc.5', cliOld, '0.2.2-rc.5').compatibilityStatus, 'incompatible');

  const home = mkTmp('dshtank-cli-home-');
  const repoDir = mkTmp('dshtank-cli-repo-');
  makeFakeRepoFiles(repoDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const cliPkgPath = path.join(home, 'cli-pkg.json');
  fs.writeFileSync(cliPkgPath, JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.0' }));
  const missingPlist = path.join(home, 'missing.plist');

  const sha = '2'.repeat(40);
  const resCliIncompat = await applyUpdate({
    home,
    repoRoot: repoDir,
    infoPlistPath: missingPlist,
    cliPkgPath,
    surface: 'cli',
    fetchImpl: async (url) => {
      if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha }) };
      if (url.includes('releases/latest')) return { ok: false, status: 404, url };
      return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
    },
  });
  assert.equal(resCliIncompat.ok, false);
  assert.equal(resCliIncompat.code, 'INCOMPATIBLE_TARGET');

  // (b) Dual-linked profiles (desktop + headless both symlinked to repoDir)
  for (const prof of ['desktop', 'headless']) {
    const nm = path.join(home, 'profiles', prof, 'node_modules');
    fs.mkdirSync(nm, { recursive: true });
    fs.symlinkSync(repoDir, path.join(nm, 'dsh-purge-tank'));
  }
  const desktopPlist = path.join(home, 'Info.plist');
  fs.writeFileSync(desktopPlist, '<plist><dict><key>CFBundleShortVersionString</key><string>0.2.2-rc.5</string></dict></plist>');

  // Desktop matches 0.2.2-rc.5, CLI is 0.2.0 -> incompatible!
  const dualBad = detectHostTargets({ home, repoRoot: repoDir, infoPlistPath: desktopPlist, cliPkgPath });
  assert.equal(dualBad.surface, 'both');
  assert.equal(evaluateCompatibility({ dshTarget: '0.2.2-rc.5', dshCliTarget: '0.2.1-rc.3' }, dualBad).compatibilityStatus, 'incompatible');

  // Upgrade CLI to 0.2.1-rc.3 -> compatible!
  fs.writeFileSync(cliPkgPath, JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.1-rc.3' }));
  const dualOk = detectHostTargets({ home, repoRoot: repoDir, infoPlistPath: desktopPlist, cliPkgPath });
  assert.equal(evaluateCompatibility({ dshTarget: '0.2.2-rc.5', dshCliTarget: '0.2.1-rc.3' }, dualOk).compatibilityStatus, 'compatible');

  // Missing CLI package when headless profile is linked -> unknown!
  fs.rmSync(cliPkgPath);
  const dualMissingCli = detectHostTargets({ home, repoRoot: repoDir, infoPlistPath: desktopPlist, cliPkgPath });
  assert.equal(evaluateCompatibility({ dshTarget: '0.2.2-rc.5', dshCliTarget: '0.2.1-rc.3' }, dualMissingCli).compatibilityStatus, 'unknown');
});

test('22. 真实双进程跨 DSH_HOME 竞争同一安装目录：第二个进程被 UPDATE_IN_FLIGHT 拦截', async () => {
  const home1 = mkTmp('dshtank-proc-h1-');
  const home2 = mkTmp('dshtank-proc-h2-');
  const parentDir = mkTmp('dshtank-proc-install-');
  const installDir = path.join(parentDir, 'dsh-purge-tank');
  makeFakeRepoFiles(installDir, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });

  const lockRoot = mkTmp('dshtank-proc-locks-');
  const updaterUrl = new URL('../lib/updater.mjs', import.meta.url).href;
  const sha = '3'.repeat(40);

  // Child 1 enters applyUpdate and pauses inside _onBeforePromote while holding the shared repoRoot lock
  const child1Script = `
    import { applyUpdate } from ${JSON.stringify(updaterUrl)};
    import zlib from 'node:zlib';
    function makeTar() {
      const entries = [
        { name: 'pkg/', type: '5', data: '' },
        { name: 'pkg/package.json', type: '0', data: JSON.stringify({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5', exports: { '.': './lib/plugin.mjs', './client': './client.js' }, dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } } }) },
        { name: 'pkg/lib/plugin.mjs', type: '0', data: 'export const name="dsh-purge-tank";export const inject=["systemPrompt"];export function apply(){}' },
        { name: 'pkg/cordis.patch.yml', type: '0', data: 'plugins:\\n  dsh-purge-tank:\\n    enabled: false\\n' },
        { name: 'pkg/locale/zh.json', type: '0', data: '{"meta":{"title":"t","description":"d"}}' },
        { name: 'pkg/locale/en.json', type: '0', data: '{"meta":{"title":"t","description":"d"}}' },
        { name: 'pkg/icon.svg', type: '0', data: '<svg></svg>' },
        { name: 'pkg/prompts/blocks.json', type: '0', data: '{"blocks":[{"id":"identity","title":"t","category":"persona","slot":"head","order":10,"content":"hi"}]}' },
        { name: 'pkg/client.js', type: '0', data: "window.__ModuleLoader__.load({ id: 'dsh-purge-tank', factory() {} });\\n" },
      ];
      const chunks = [];
      for (const e of entries) {
        const h = Buffer.alloc(512, 0);
        const d = e.type === '5' ? Buffer.alloc(0) : Buffer.from(e.data, 'utf8');
        h.write(e.name, 0, 100, 'utf8');
        h.write((e.type === '5' ? 0o755 : 0o644).toString(8).padStart(7, '0') + '\\0', 100, 8, 'ascii');
        h.write('0000000\\0', 108, 8, 'ascii');
        h.write('0000000\\0', 116, 8, 'ascii');
        h.write(d.length.toString(8).padStart(11, '0') + '\\0', 124, 12, 'ascii');
        h.write('00000000000\\0', 136, 12, 'ascii');
        h.fill(0x20, 148, 156);
        h[156] = e.type.charCodeAt(0);
        h.write('ustar\\0', 257, 6, 'ascii');
        h.write('00', 263, 2, 'ascii');
        let s = 0; for (let i = 0; i < 512; i++) s += h[i];
        h.write(s.toString(8).padStart(6, '0') + '\\0 ', 148, 8, 'ascii');
        chunks.push(h);
        if (d.length > 0) {
          chunks.push(d);
          if (d.length % 512) chunks.push(Buffer.alloc(512 - (d.length % 512), 0));
        }
      }
      chunks.push(Buffer.alloc(1024, 0));
      return zlib.gzipSync(Buffer.concat(chunks));
    }
    const tarGz = makeTar();
    const res = await applyUpdate({
      home: ${JSON.stringify(home1)},
      repoRoot: ${JSON.stringify(installDir)},
      lockRoot: ${JSON.stringify(lockRoot)},
      installedDshVersion: '0.2.2-rc.5',
      fetchImpl: async (url) => {
        if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: ${JSON.stringify(sha)} }) };
        if (url.includes('releases/latest')) return { ok: false, status: 404, url };
        if (url.includes('codeload.github.com')) return new Response(tarGz, { status: 200 });
        return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
      },
      _onBeforePromote: async () => {
        console.log('LOCK_HELD');
        await new Promise((resolve) => {
          process.stdin.once('data', resolve);
          process.stdin.once('end', resolve);
          process.stdin.resume();
        });
      },
    });
    console.log(JSON.stringify({ ok: res.ok, code: res.code || '', toVersion: res.toVersion || '' }));
  `;

  const child1 = spawn(process.execPath, ['--input-type=module', '-e', child1Script], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let c1Err = '';
  child1.stderr.on('data', (d) => { c1Err += d; });

  await new Promise((resolve, reject) => {
    let out = '';
    const onData = (d) => {
      out += d.toString('utf8');
      if (out.includes('LOCK_HELD')) {
        child1.stdout.off('data', onData);
        resolve();
      }
    };
    child1.stdout.on('data', onData);
    child1.on('error', reject);
    child1.on('exit', (code) => {
      if (!out.includes('LOCK_HELD')) reject(new Error(`child1 exited early (${code}): ${c1Err}`));
    });
  });

  // Child 2 uses a DIFFERENT DSH_HOME (home2) against the SAME installDir -> MUST collide on shared repoRoot lock!
  const child2Script = `
    import { applyUpdate } from ${JSON.stringify(updaterUrl)};
    const res = await applyUpdate({
      home: ${JSON.stringify(home2)},
      repoRoot: ${JSON.stringify(installDir)},
      lockRoot: ${JSON.stringify(lockRoot)},
      installedDshVersion: '0.2.2-rc.5',
    });
    console.log(JSON.stringify({ ok: res.ok, status: res.status, code: res.code }));
  `;
  const child2Out = await new Promise((resolve, reject) => {
    const child2 = spawn(process.execPath, ['--input-type=module', '-e', child2Script], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child2.stdout.on('data', (d) => { out += d; });
    child2.stderr.on('data', (d) => { err += d; });
    child2.on('error', reject);
    child2.on('close', (code) => {
      if (code !== 0) return reject(new Error(`child2 failed (${code}): ${err}`));
      resolve(JSON.parse(out.trim()));
    });
  });

  assert.equal(child2Out.ok, false);
  assert.equal(child2Out.status, 409);
  assert.equal(child2Out.code, 'UPDATE_IN_FLIGHT');

  // Release child1 to complete cleanly
  const child1Final = await new Promise((resolve, reject) => {
    let out = '';
    child1.stdout.on('data', (d) => { out += d; });
    child1.on('close', (code) => {
      if (code !== 0) return reject(new Error(`child1 close (${code}): ${c1Err}`));
      const lines = out.trim().split('\n').filter(Boolean);
      resolve(JSON.parse(lines[lines.length - 1]));
    });
    child1.stdin.write('GO\n');
    child1.stdin.end();
  });

  assert.equal(child1Final.ok, true);
  assert.equal(child1Final.toVersion, '2.4.0');
  assert.equal(isOsLockHeld(`${getApplyLockDir(installDir, lockRoot)}.sqlite`), false);
});

test('23. 回归防线：Git 越界提交不误重置 / 状态写入失败回滚 / 固定检查不合并非固定检查 / dshCliTarget 不匹配 / 越界重定向 / PAX g / CLI 包名与未链接面检测', async () => {
  // (a) Git: intervening commit changes HEAD -> ROLLBACK_REQUIRED without clobbering; post-verify state write fail -> GIT_POST_MERGE_ROLLED_BACK
  const home = mkTmp();
  const upstreamBare = mkTmp('dshtank-reg-bare-');
  const workSeed = mkTmp('dshtank-reg-seed-');
  const localRepo = mkTmp('dshtank-reg-local-');

  execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: upstreamBare, stdio: 'pipe' });
  makeFakeRepoFiles(workSeed, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const seedGit = initGitRepo(workSeed, 'main');
  seedGit(['remote', 'add', 'origin', upstreamBare]);
  seedGit(['push', '-u', 'origin', 'main']);
  execFileSync('git', ['clone', '--branch', 'main', upstreamBare, localRepo], { stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: localRepo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Tester'], { cwd: localRepo, stdio: 'pipe' });
  const initSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: localRepo, encoding: 'utf8' }).trim();

  makeFakeRepoFiles(workSeed, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  seedGit(['add', '.']);
  seedGit(['commit', '-m', 'bump 2.4.0']);
  seedGit(['push', 'origin', 'main']);
  const targetSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workSeed, encoding: 'utf8' }).trim();

  const gitFetchImpl = async (url) => {
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: targetSha }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
  };

  // (a1) Post-verify state write failure rolls back cleanly to initSha
  const resStateFail = await applyUpdate({
    home,
    repoRoot: localRepo,
    fetchImpl: gitFetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    allowLocalRemoteForTest: true,
    _onAfterGitVerifyBeforeState: () => {
      throw new Error('injected state write failure');
    },
  });
  assert.equal(resStateFail.ok, false);
  assert.equal(resStateFail.code, 'GIT_POST_MERGE_ROLLED_BACK');
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: localRepo, encoding: 'utf8' }).trim(), initSha);

  // (a2) Intervening user commit changes HEAD post-merge -> refuses git reset --hard and preserves intervening commit!
  let userCommitSha = '';
  const resIntervening = await applyUpdate({
    home,
    repoRoot: localRepo,
    fetchImpl: gitFetchImpl,
    installedDshVersion: '0.2.2-rc.5',
    allowLocalRemoteForTest: true,
    _onAfterGitMerge: ({ resolvedRoot }) => {
      fs.writeFileSync(path.join(resolvedRoot, 'user-note.txt'), 'keep me\n');
      execFileSync('git', ['add', 'user-note.txt'], { cwd: resolvedRoot, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'user intervening commit'], { cwd: resolvedRoot, stdio: 'pipe' });
      userCommitSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: resolvedRoot, encoding: 'utf8' }).trim();
    },
  });
  assert.equal(resIntervening.ok, false);
  assert.equal(resIntervening.code, 'ROLLBACK_REQUIRED');
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: localRepo, encoding: 'utf8' }).trim(), userCommitSha);

  // (b) Pinned vs unpinned checkForUpdates do NOT coalesce
  const coalHome = mkTmp();
  let releaseUnpinned;
  const unpinnedGate = new Promise((r) => { releaseUnpinned = r; });
  const pUnpinned = checkForUpdates({
    home: coalHome,
    mode: 'manual',
    requireCommitPin: false,
    fetchImpl: async (url) => {
      if (url.includes('/commits/')) return { ok: false, status: 404, url };
      if (url.includes('releases/latest')) return { ok: false, status: 404, url };
      await unpinnedGate;
      return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
    },
  });
  const pPinned = checkForUpdates({
    home: coalHome,
    mode: 'manual',
    requireCommitPin: true,
    fetchImpl: async () => ({ ok: false, status: 404 }),
  });
  const pinnedOut = await pPinned;
  releaseUnpinned();
  const unpinnedOut = await pUnpinned;
  assert.equal(pinnedOut.checked, false);
  assert.match(pinnedOut.networkError, /commit pin required/);
  assert.equal(unpinnedOut.checked, true);

  // (c) dshCliTarget mismatch triggers ARTIFACT_MISMATCH, and off-repo redirect triggers DISALLOWED_REDIRECT
  const tarParent = mkTmp('dshtank-reg-tar-');
  const tarInstall = path.join(tarParent, 'dsh-purge-tank');
  makeFakeRepoFiles(tarInstall, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const sha = '9'.repeat(40);
  const mismatchedCliTar = makeTarGz([
    { name: 'pkg/', type: '5' },
    {
      name: 'pkg/package.json',
      type: '0',
      content: JSON.stringify({
        name: 'dsh-purge-tank',
        version: '2.4.0',
        dshTarget: '0.2.2-rc.5',
        dshCliTarget: '0.9.0',
        exports: { '.': './lib/plugin.mjs', './client': './client.js' },
        dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
      }),
    },
    ...makeValidTarEntries('pkg', { version: '2.4.0' }).slice(2),
  ]);
  const resCliMismatch = await applyUpdate({
    home: mkTmp(),
    repoRoot: tarInstall,
    installedDshVersion: '0.2.2-rc.5',
    fetchImpl: async (url) => {
      if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha }) };
      if (url.includes('releases/latest')) return { ok: false, status: 404, url };
      if (url.includes('codeload.github.com')) return new Response(mismatchedCliTar, { status: 200 });
      return {
        ok: true,
        status: 200,
        url,
        json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5', dshCliTarget: '0.2.1-rc.3' }),
      };
    },
  });
  assert.equal(resCliMismatch.ok, false);
  assert.equal(resCliMismatch.code, 'ARTIFACT_MISMATCH');

  const resBadRedirect = await applyUpdate({
    home: mkTmp(),
    repoRoot: tarInstall,
    installedDshVersion: '0.2.2-rc.5',
    fetchImpl: async (url) => {
      if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha }) };
      if (url.includes('releases/latest')) return { ok: false, status: 404, url };
      if (url.includes('codeload.github.com')) {
        return {
          ok: false,
          status: 302,
          headers: new Headers({ location: 'https://codeload.github.com/attacker/evil-repo/tar.gz/main' }),
        };
      }
      return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
    },
  });
  assert.equal(resBadRedirect.ok, false);
  assert.equal(resBadRedirect.code, 'DISALLOWED_REDIRECT');

  // (d) Reject global PAX 'g' header and missing explicit root directory header
  const paxGlobalTar = makeTarBuffer([
    { name: 'root/', type: '5' },
    { name: 'pax_global_header', type: 'g', content: '52 comment=abc\n' },
    { name: 'root/package.json', type: '0', content: '{}' },
  ]);
  assert.throws(() => parseTarArchive(paxGlobalTar), /Unsupported global PAX header/);

  const noRootDirTar = makeTarBuffer([
    { name: 'root/package.json', type: '0', content: '{}' },
  ]);
  assert.throws(() => parseTarArchive(noRootDirTar), /missing valid single root directory/);

  // (e) Wrong-name CLI package.json is ignored & unlinked CLI surface checks CLI compatibility
  const cliEnv = mkTmp('dshtank-cli-ident-');
  const fakeBinDir = path.join(cliEnv, 'bin');
  const fakeRealDir = path.join(cliEnv, 'lib/node_modules/@deepseek-ai/dsh/lib');
  const fakePkgDir = path.join(cliEnv, 'lib/node_modules/@deepseek-ai/dsh');
  fs.mkdirSync(fakeBinDir, { recursive: true });
  fs.mkdirSync(fakeRealDir, { recursive: true });
  fs.writeFileSync(path.join(fakeRealDir, 'bin.js'), '#!/usr/bin/env node\n');
  fs.symlinkSync(path.join(fakeRealDir, 'bin.js'), path.join(fakeBinDir, 'dsh'));
  fs.writeFileSync(path.join(cliEnv, 'lib/package.json'), JSON.stringify({ name: 'wrong-pkg', version: '9.9.9' }));
  fs.writeFileSync(path.join(fakePkgDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.0' }));
  const wrongCliPkg = path.join(cliEnv, 'wrong.json');
  fs.writeFileSync(wrongCliPkg, JSON.stringify({ name: 'not-dsh', version: '0.2.1-rc.3' }));
  const missingPlist = path.join(cliEnv, 'missing.plist');
  assert.equal(detectHostTargets({ infoPlistPath: missingPlist, cliPkgPath: wrongCliPkg }).cliVersion, '');

  const desktopPlist = path.join(cliEnv, 'Info.plist');
  fs.writeFileSync(desktopPlist, '<plist><dict><key>CFBundleShortVersionString</key><string>0.2.2-rc.5</string></dict></plist>');
  const unlinkedSurface = detectCliSurfaceForRepo(tarInstall, cliEnv);
  assert.equal(unlinkedSurface, 'cli');
  const unlinkedTargets = detectHostTargets({
    home: cliEnv,
    repoRoot: tarInstall,
    infoPlistPath: desktopPlist,
    cliBinPath: path.join(fakeBinDir, 'dsh'),
    surface: unlinkedSurface,
  });
  assert.equal(unlinkedTargets.surface, 'cli');
  assert.equal(unlinkedTargets.cliVersion, '0.2.0');
  assert.equal(
    evaluateCompatibility({ dshTarget: '0.2.2-rc.5', dshCliTarget: '0.2.1-rc.3' }, unlinkedTargets).compatibilityStatus,
    'incompatible',
  );
});

test('24. Round 4 回归防线：git archive pax_global_header / fail-closed 恢复 / Git 脏工作区拒绝回滚 / 严格固定重定向 / 双链接 surface:desktop 联合校验', async () => {
  // (a) Real git archive --format=tar.gz emits pax_global_header comment=<sha> and parses cleanly
  const archiveRepo = mkTmp('dshtank-git-archive-');
  makeFakeRepoFiles(archiveRepo, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  initGitRepo(archiveRepo, 'main');
  const archiveGz = execFileSync('git', ['archive', '--format=tar.gz', '--prefix=dsh-purge-tank-main/', 'HEAD'], {
    cwd: archiveRepo,
  });
  const parsedArchive = parseTarArchive(zlib.gunzipSync(archiveGz));
  assert.equal(parsedArchive.rootDirName, 'dsh-purge-tank-main');
  assert.ok(parsedArchive.entries.some((e) => e.relPath === 'package.json'));

  // Fake global PAX 'g' headers with path=... or non-SHA comment or size > 1024 MUST still throw
  assert.throws(() => parseTarArchive(makeTarBuffer([
    { name: 'pax_global_header', type: 'g', content: `52 comment=${'a'.repeat(40)}\n15 path=evil/\n` },
    { name: 'root/', type: '5' },
    { name: 'root/package.json', type: '0', content: '{}' },
  ])), /Unsupported global PAX header/);
  assert.throws(() => parseTarArchive(makeTarBuffer([
    { name: 'pax_global_header', type: 'g', content: '20 comment=not-a-sha\n' },
    { name: 'root/', type: '5' },
    { name: 'root/package.json', type: '0', content: '{}' },
  ])), /Unsupported global PAX header/);
  assert.throws(() => parseTarArchive(makeTarBuffer([
    { name: 'pax_global_header', type: 'g', content: `1035 comment=${'a'.repeat(1020)}\n` },
    { name: 'root/', type: '5' },
    { name: 'root/package.json', type: '0', content: '{}' },
  ])), /Unsupported global PAX header/);

  // (b) Fail-closed recovery: corrupt journal is NOT deleted and blocks applyUpdate with 409 RECOVERY_REQUIRED
  const recHome = mkTmp('dshtank-rec-fc-');
  const recShared = mkTmp('dshtank-rec-shared-');
  const recParent = mkTmp('dshtank-rec-parent-');
  const recInstall = path.join(recParent, 'dsh-purge-tank');
  makeFakeRepoFiles(recInstall, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const recJournal = getPromoteJournalPath(recInstall, recShared);
  fs.mkdirSync(path.dirname(recJournal), { recursive: true });
  fs.writeFileSync(recJournal, '{corrupt json');

  const corruptRec = await recoverIncompletePromotion(recHome, recInstall, { sharedStateRoot: recShared });
  assert.equal(corruptRec.recovered, false);
  assert.equal(corruptRec.recoveryRequired, true);
  assert.equal(fs.existsSync(recJournal), true, 'Corrupt journal must NOT be deleted');
  const resCorruptBlocked = await applyUpdate({
    home: recHome,
    repoRoot: recInstall,
    sharedStateRoot: recShared,
    installedDshVersion: '0.2.2-rc.5',
  });
  assert.equal(resCorruptBlocked.ok, false);
  assert.equal(resCorruptBlocked.status, 409);
  assert.equal(resCorruptBlocked.code, 'RECOVERY_REQUIRED');

  // (b2) swapping with missing backupDir and corrupt/mismatched live dir keeps journal & requires recovery
  fs.writeFileSync(recJournal, JSON.stringify({
    phase: 'swapping',
    resolvedRoot: recInstall,
    backupDir: `${recInstall}.bak-missing`,
    fromVersion: '2.2.0',
    toVersion: '2.4.0',
  }));
  const mismatchRec = await recoverIncompletePromotion(recHome, recInstall, { sharedStateRoot: recShared });
  assert.equal(mismatchRec.recovered, false);
  assert.equal(mismatchRec.recoveryRequired, true);
  assert.equal(fs.existsSync(recJournal), true);

  // (b3) swapping with backupDir present, liveValid true, but writeUpdateState failing -> recoveryRequired: true
  const stateFailHome = mkTmp('dshtank-rec-stfail-');
  fs.mkdirSync(getUpdateStatePath(stateFailHome), { recursive: true }); // directory at update-state.json causes writeUpdateState to fail
  const bakLiveValid = `${recInstall}.bak-live-ok`;
  makeFakeRepoFiles(bakLiveValid, { version: '2.2.0', dshTarget: '0.2.2-rc.5' });
  makeFakeRepoFiles(recInstall, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  fs.writeFileSync(recJournal, JSON.stringify({
    phase: 'swapping',
    resolvedRoot: recInstall,
    backupDir: bakLiveValid,
    fromVersion: '2.2.0',
    toVersion: '2.4.0',
  }));
  const stateWriteFailRec = await recoverIncompletePromotion(stateFailHome, recInstall, { sharedStateRoot: recShared });
  assert.equal(stateWriteFailRec.recovered, false);
  assert.equal(stateWriteFailRec.recoveryRequired, true);
  assert.equal(fs.existsSync(bakLiveValid), true);

  // (b4) backupDir with broken runtime export caught by full verifyUpdatedDir during restore
  const bakBroken = `${recInstall}.bak-broken-entry`;
  makeFakeRepoFiles(bakBroken, { version: '2.2.0', dshTarget: '0.2.2-rc.5' });
  fs.writeFileSync(path.join(bakBroken, 'lib/plugin.mjs'), 'export const name = "wrong";\n');
  fs.rmSync(recInstall, { recursive: true, force: true });
  fs.writeFileSync(recJournal, JSON.stringify({
    phase: 'swapping',
    resolvedRoot: recInstall,
    backupDir: bakBroken,
    fromVersion: '2.2.0',
    toVersion: '2.4.0',
  }));
  const brokenBakRec = await recoverIncompletePromotion(recHome, recInstall, { sharedStateRoot: recShared });
  assert.equal(brokenBakRec.recovered, false);
  assert.equal(brokenBakRec.recoveryRequired, true);
  assert.equal(fs.existsSync(recInstall), false);

  // (c) Safe conditional ref Git rollback: dirty tracked/untracked file during _onAfterGitVerifyBeforeState + failing state write -> ROLLBACK_REQUIRED without reset --hard
  const rbHome = mkTmp('dshtank-git-rb-dirty-home-');
  const rbBare = mkTmp('dshtank-git-rb-bare-');
  const rbSeed = mkTmp('dshtank-git-rb-seed-');
  const rbLocal = mkTmp('dshtank-git-rb-local-');
  execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: rbBare, stdio: 'pipe' });
  makeFakeRepoFiles(rbSeed, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const rbSeedGit = initGitRepo(rbSeed, 'main');
  rbSeedGit(['remote', 'add', 'origin', rbBare]);
  rbSeedGit(['push', '-u', 'origin', 'main']);
  execFileSync('git', ['clone', '--branch', 'main', rbBare, rbLocal], { stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: rbLocal, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Tester'], { cwd: rbLocal, stdio: 'pipe' });

  makeFakeRepoFiles(rbSeed, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  rbSeedGit(['add', '.']);
  rbSeedGit(['commit', '-m', 'bump 2.4.0']);
  rbSeedGit(['push', 'origin', 'main']);
  const rbTargetSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rbSeed, encoding: 'utf8' }).trim();

  const resDirtyRollback = await applyUpdate({
    home: rbHome,
    repoRoot: rbLocal,
    installedDshVersion: '0.2.2-rc.5',
    allowLocalRemoteForTest: true,
    fetchImpl: async (url) => {
      if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: rbTargetSha }) };
      if (url.includes('releases/latest')) return { ok: false, status: 404, url };
      return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
    },
    _onAfterGitVerifyBeforeState: ({ resolvedRoot }) => {
      fs.appendFileSync(path.join(resolvedRoot, 'README.md'), 'user local edit\n');
      fs.writeFileSync(path.join(resolvedRoot, 'untracked-user.txt'), 'keep untracked\n');
      throw new Error('simulated writeUpdateState failure');
    },
  });
  assert.equal(resDirtyRollback.ok, false);
  assert.equal(resDirtyRollback.code, 'ROLLBACK_REQUIRED');
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rbLocal, encoding: 'utf8' }).trim(), rbTargetSha);
  assert.equal(fs.readFileSync(path.join(rbLocal, 'README.md'), 'utf8'), 'user local edit\n');
  assert.equal(fs.readFileSync(path.join(rbLocal, 'untracked-user.txt'), 'utf8'), 'keep untracked\n');

  // (d) Strict pinned redirect validation
  const redirSha = '7'.repeat(40);
  const slug = 'xzbdqian10nian/dsh-purge-tank';

  // (d1) manifest redirect to api.github.com/repos/${slug}/contents/package.json WITHOUT ?ref=
  await assert.rejects(
    () => fetchRemoteMetadata({
      requireCommitPin: true,
      fetchImpl: async (url) => {
        if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: redirSha }) };
        return {
          ok: false,
          status: 302,
          headers: new Headers({ location: `https://api.github.com/repos/${slug}/contents/package.json` }),
        };
      },
    }),
    /Disallowed redirect for pinned manifest/,
  );

  // (d2) manifest redirect to github.com/${slug}/releases/latest
  await assert.rejects(
    () => fetchRemoteMetadata({
      requireCommitPin: true,
      fetchImpl: async (url) => {
        if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: redirSha }) };
        return {
          ok: false,
          status: 302,
          headers: new Headers({ location: `https://github.com/${slug}/releases/latest` }),
        };
      },
    }),
    /Disallowed redirect for pinned manifest/,
  );

  // (d3) pinned tarball redirect to objects.githubusercontent.com
  const redirParent = mkTmp('dshtank-redir-tar-');
  const redirInstall = path.join(redirParent, 'dsh-purge-tank');
  makeFakeRepoFiles(redirInstall, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  const resTarRedir = await applyUpdate({
    home: mkTmp(),
    repoRoot: redirInstall,
    installedDshVersion: '0.2.2-rc.5',
    fetchImpl: async (url) => {
      if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: redirSha }) };
      if (url.includes('releases/latest')) return { ok: false, status: 404, url };
      if (url.includes('codeload.github.com')) {
        return {
          ok: false,
          status: 302,
          headers: new Headers({ location: 'https://objects.githubusercontent.com/github-production-release-asset/12345' }),
        };
      }
      return { ok: true, status: 200, url, json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }) };
    },
  });
  assert.equal(resTarRedir.ok, false);
  assert.equal(resTarRedir.code, 'DISALLOWED_REDIRECT');

  // (e) plugin.mjs-style surface: 'desktop' on a dual-linked checkout MUST still catch incompatible CLI 0.2.0
  const dualHome = mkTmp('dshtank-dual-plugin-');
  const dualRepo = mkTmp('dshtank-dual-repo-');
  makeFakeRepoFiles(dualRepo, { version: '2.3.0', dshTarget: '0.2.2-rc.5' });
  for (const prof of ['desktop', 'headless']) {
    const nm = path.join(dualHome, 'profiles', prof, 'node_modules');
    fs.mkdirSync(nm, { recursive: true });
    fs.symlinkSync(dualRepo, path.join(nm, 'dsh-purge-tank'));
  }
  const dualPlist = path.join(dualHome, 'Info.plist');
  fs.writeFileSync(dualPlist, '<plist><dict><key>CFBundleShortVersionString</key><string>0.2.2-rc.5</string></dict></plist>');
  const dualCliPkg = path.join(dualHome, 'cli-package.json');
  fs.writeFileSync(dualCliPkg, JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.0' }));

  const dualWithDesktopSurface = detectHostTargets({
    home: dualHome,
    repoRoot: dualRepo,
    infoPlistPath: dualPlist,
    cliPkgPath: dualCliPkg,
    surface: 'desktop',
  });
  assert.equal(dualWithDesktopSurface.surface, 'both');
  assert.deepEqual(dualWithDesktopSurface.linkedSurfaces, ['desktop', 'cli']);
  assert.equal(
    evaluateCompatibility({ dshTarget: '0.2.2-rc.5', dshCliTarget: '0.2.1-rc.3' }, dualWithDesktopSurface).compatibilityStatus,
    'incompatible',
  );
});
