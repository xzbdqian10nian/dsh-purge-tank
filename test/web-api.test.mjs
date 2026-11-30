import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { createWebApiHandlers } from '../lib/web-api.mjs';
import { MAX_WORKSPACE_BYTES, getWorkspacePath, readWorkspace } from '../lib/composer.mjs';
import { applyProfile, readCurrentPrompt, readRuntimeState, writeRuntimeState } from '../lib/profiles.mjs';

function mockReq({ method = 'GET', url = '/', headers = {}, body = null, remoteAddress = '127.0.0.1' } = {}) {
  const chunks = body === null ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const req = Readable.from(chunks);
  req.method = method;
  req.url = url;
  req.headers = headers;
  req.socket = { remoteAddress };
  return req;
}

function mockRes() {
  let status = 200;
  let headers = {};
  let raw = '';
  return {
    writeHead(s, h = {}) {
      status = s;
      headers = h;
    },
    end(chunk = '') {
      raw += String(chunk);
    },
    get result() {
      let json = null;
      try { json = raw ? JSON.parse(raw) : null; } catch { /* ignore */ }
      return { status, headers, raw, json };
    },
  };
}

test('web-api 安全校验：拒绝 cross-site、DNS 重绑定非 loopback Host 与非 JSON POST，放行 Electron 转发与 loopback', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-web-'));
  const handlers = createWebApiHandlers({ home, version: '2.2.2' });

  const resCross = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ headers: { 'sec-fetch-site': 'cross-site' } }), resCross);
  assert.equal(resCross.result.status, 403);

  const resSameSite = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ headers: { 'sec-fetch-site': 'same-site' } }), resSameSite);
  assert.equal(resSameSite.result.status, 403);

  const resOrigin = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ headers: { origin: 'http://evil.com', host: '127.0.0.1:43120' } }), resOrigin);
  assert.equal(resOrigin.result.status, 403);

  // DNS rebinding: matching non-loopback Host + Origin must still be rejected
  const resRebind = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({
    headers: { host: 'evil.local:1234', origin: 'http://evil.local:1234' },
  }), resRebind);
  assert.equal(resRebind.result.status, 403);

  const resRemote = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ remoteAddress: '192.168.1.50' }), resRemote);
  assert.equal(resRemote.result.status, 403);

  const resNotJson = mockRes();
  await handlers['/dsh-purge-tank/config'](mockReq({ method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }), resNotJson);
  assert.equal(resNotJson.result.status, 415);

  const resFakeJson = mockRes();
  await handlers['/dsh-purge-tank/config'](mockReq({
    method: 'POST',
    headers: { 'content-type': 'text/plain; application/json' },
    body: '{}',
  }), resFakeJson);
  assert.equal(resFakeJson.result.status, 415);

  // Electron forwardWebRequest omits host/origin/sec-fetch-site
  const resElectron = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ headers: {} }), resElectron);
  assert.equal(resElectron.result.status, 200);

  // Direct loopback IPv4 & IPv6 with matching origin succeed
  const resLoopbackV4 = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({
    headers: { host: '127.0.0.1:43120', origin: 'http://127.0.0.1:43120', 'sec-fetch-site': 'same-origin' },
  }), resLoopbackV4);
  assert.equal(resLoopbackV4.result.status, 200);

  const resLoopbackV6 = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({
    remoteAddress: '::1',
    headers: { host: '[::1]:43120', origin: 'http://[::1]:43120' },
  }), resLoopbackV6);
  assert.equal(resLoopbackV6.result.status, 200);
});

test('web-api 独立实例不传 getFlags 时动态读取 state.json', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-web-standalone-'));
  writeRuntimeState({ promptMode: 'modular', anchor: false, stripWebUntrusted: true }, home);
  const handlers = createWebApiHandlers({ home, version: '2.2.2' });

  const resStatus = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq(), resStatus);
  assert.equal(resStatus.result.status, 200);
  assert.equal(resStatus.result.json.flags.promptMode, 'modular');
  assert.equal(resStatus.result.json.flags.anchor, false);
  assert.equal(resStatus.result.json.flags.stripWebUntrusted, true);

  const resWs = mockRes();
  await handlers['/dsh-purge-tank/workspace'](mockReq(), resWs);
  assert.equal(resWs.result.status, 200);
  assert.equal(resWs.result.json.promptMode, 'modular');
});

test('web-api GET/POST status, config, prompt 完整流转', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-web2-'));
  applyProfile('default', home);
  const handlers = createWebApiHandlers({
    home,
    version: '2.2.2',
    getTelemetry: () => ({ snapshot: [{ name: 'dsh-purge-tank:inject', order: -2000, chars: 10, status: 'injected' }] }),
  });

  const resGet = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq(), resGet);
  assert.equal(resGet.result.status, 200);
  assert.equal(resGet.result.json.version, '2.2.2');
  assert.equal(resGet.result.json.prompt.matchedProfile, 'default');
  assert.equal(resGet.result.json.lastSnapshot.length, 1);
  assert.ok(resGet.result.json.activePreset);

  const resCfg = mockRes();
  await handlers['/dsh-purge-tank/config'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { anchor: false, stripWebUntrusted: true, promptMode: 'modular' },
    }),
    resCfg,
  );
  assert.equal(resCfg.result.status, 200);
  assert.equal(readRuntimeState(home).anchor, false);
  assert.equal(readRuntimeState(home).stripWebUntrusted, true);
  assert.equal(readRuntimeState(home).promptMode, 'modular');

  const resRawMode = mockRes();
  await handlers['/dsh-purge-tank/config'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { promptMode: 'raw-file' },
    }),
    resRawMode,
  );
  assert.equal(resRawMode.result.status, 200);
  assert.equal(readRuntimeState(home).promptMode, 'raw-file');

  const resBackModular = mockRes();
  await handlers['/dsh-purge-tank/config'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { promptMode: 'modular' },
    }),
    resBackModular,
  );
  assert.equal(resBackModular.result.status, 200);
  assert.equal(readRuntimeState(home).promptMode, 'modular');

  const resPreview = mockRes();
  await handlers['/dsh-purge-tank/prompt'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'apply-persona', personaName: '星辰', userName: 'Tank', personaTraits: '直接精准', previewOnly: true },
    }),
    resPreview,
  );
  assert.equal(resPreview.result.status, 200);
  assert.ok(resPreview.result.json.preview.includes('你的名字是 星辰；用户是 Tank。'));

  const resSave = mockRes();
  await handlers['/dsh-purge-tank/prompt'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'apply-profile', profileId: 'clean' },
    }),
    resSave,
  );
  assert.equal(resSave.result.status, 200);
  assert.equal(resSave.result.json.prompt.matchedProfile, 'clean');
});

test('web-api GET/POST /dsh-purge-tank/workspace 模块化编排流转', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-ws-'));
  applyProfile('clean', home);
  const handlers = createWebApiHandlers({ home, version: '2.2.2' });

  const wsGet = mockRes();
  await handlers['/dsh-purge-tank/workspace'](mockReq(), wsGet);
  assert.equal(wsGet.result.status, 200);
  assert.equal(wsGet.result.json.workspace.presets.length, 4);
  const rev0 = wsGet.result.json.workspace.revision;

  // Missing / null / empty / non-integer expectedRevision MUST return 400 MISSING_REVISION across all 9 actions
  for (const actionBody of [
    { action: 'select-preset', presetId: 'dev-compact' },
    { action: 'save-preset', preset: {}, expectedRevision: null },
    { action: 'duplicate-preset', sourceId: 'dev-compact', expectedRevision: '' },
    { action: 'delete-preset', presetId: 'custom-x', expectedRevision: '1' },
    { action: 'reset-preset', presetId: 'dev-compact', expectedRevision: 0 },
    { action: 'update-variables', variables: { char: 'x' }, expectedRevision: 1.5 },
    { action: 'import-preset', payload: {}, expectedRevision: true },
    { action: 'import-raw-prompt', text: 'hi' },
    { action: 'sync-to-file', expectedRevision: null },
  ]) {
    const resMissing = mockRes();
    await handlers['/dsh-purge-tank/workspace'](
      mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: actionBody }),
      resMissing,
    );
    assert.equal(resMissing.result.status, 400);
    assert.equal(resMissing.result.json.ok, false);
    assert.equal(resMissing.result.json.code, 'MISSING_REVISION');
  }

  const wsSel = mockRes();
  await handlers['/dsh-purge-tank/workspace'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'select-preset', presetId: 'dev-compact', activateModular: true, expectedRevision: rev0 },
    }),
    wsSel,
  );
  assert.equal(wsSel.result.status, 200);
  assert.equal(wsSel.result.json.compiled.presetId, 'dev-compact');
  assert.equal(readRuntimeState(home).promptMode, 'modular');
  const rev1 = wsSel.result.json.workspace.revision;

  const wsVars = mockRes();
  await handlers['/dsh-purge-tank/workspace'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'update-variables', variables: { char: '青鸾', user: 'Tank' }, expectedRevision: rev1 },
    }),
    wsVars,
  );
  assert.equal(wsVars.result.status, 200);
  assert.ok(wsVars.result.json.compiled.headText.includes('你的名字是 青鸾；用户是 Tank。'));
  const rev2 = wsVars.result.json.workspace.revision;

  const wsSplit = mockRes();
  await handlers['/dsh-purge-tank/workspace'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'import-raw-prompt', name: '从文件拆分测试', activateModular: true, expectedRevision: rev2 },
    }),
    wsSplit,
  );
  assert.equal(wsSplit.result.status, 200);
  assert.equal(wsSplit.result.json.compiled.presetName, '从文件拆分测试');
  const currentRev = wsSplit.result.json.workspace.revision;

  // Stale expectedRevision returns 409 REVISION_CONFLICT with ok: false
  const wsConflict = mockRes();
  await handlers['/dsh-purge-tank/workspace'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'select-preset', presetId: 'full-clean', expectedRevision: currentRev - 1 },
    }),
    wsConflict,
  );
  assert.equal(wsConflict.result.status, 409);
  assert.equal(wsConflict.result.json.ok, false);
  assert.equal(wsConflict.result.json.code, 'REVISION_CONFLICT');
  assert.equal(wsConflict.result.json.workspace.revision, currentRev);

  // Stale expectedRevision is also enforced on sync-to-file, import-preset, and import-raw-prompt
  const promptBeforeSync = readCurrentPrompt(home).text;
  for (const body of [
    { action: 'sync-to-file', expectedRevision: currentRev - 1 },
    { action: 'import-preset', payload: { name: '冲突导入', blocks: [{ id: 'b1', title: 'B', category: 'rules', slot: 'head', order: 1, content: 'x' }] }, expectedRevision: currentRev - 1 },
    { action: 'import-raw-prompt', text: '## 冲突拆分\nhello', expectedRevision: currentRev - 1 },
  ]) {
    const resC = mockRes();
    await handlers['/dsh-purge-tank/workspace'](
      mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      resC,
    );
    assert.equal(resC.result.status, 409);
    assert.equal(resC.result.json.ok, false);
    assert.equal(resC.result.json.code, 'REVISION_CONFLICT');
  }
  assert.equal(readCurrentPrompt(home).text, promptBeforeSync);

  // Partial dirty-key update-variables preserves other variables
  const wsPartialVars = mockRes();
  await handlers['/dsh-purge-tank/workspace'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'update-variables', variables: { char: '小月' }, expectedRevision: currentRev },
    }),
    wsPartialVars,
  );
  assert.equal(wsPartialVars.result.status, 200);
  assert.equal(wsPartialVars.result.json.workspace.variables.char, '小月');
  assert.equal(wsPartialVars.result.json.workspace.variables.user, 'Tank');
  const revAfterPartial = wsPartialVars.result.json.workspace.revision;

  // Matching expectedRevision succeeds and increments revision
  const wsOkRev = mockRes();
  await handlers['/dsh-purge-tank/workspace'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'select-preset', presetId: 'full-clean', expectedRevision: revAfterPartial },
    }),
    wsOkRev,
  );
  assert.equal(wsOkRev.result.status, 200);
  assert.equal(wsOkRev.result.json.workspace.revision, revAfterPartial + 1);

  // Hand-edited oversized workspace (> 256KB) does not 500 GET /workspace and returns repairable error payload with real revision
  const wsOnDisk = readWorkspace(home);
  wsOnDisk.activePresetId = 'oversized-test';
  wsOnDisk.presets.push({
    id: 'oversized-test',
    name: 'Oversized',
    builtin: false,
    blocks: [{ id: 'huge', title: 'Huge', category: 'custom', slot: 'head', order: 1, enabled: true, content: 'A'.repeat(266240) }],
  });
  fs.writeFileSync(getWorkspacePath(home), JSON.stringify(wsOnDisk, null, 2));
  const wsHugeGet = mockRes();
  await handlers['/dsh-purge-tank/workspace'](mockReq(), wsHugeGet);
  assert.equal(wsHugeGet.result.status, 200);
  assert.equal(wsHugeGet.result.json.ok, true);
  assert.equal(wsHugeGet.result.json.workspaceError.code, 'PRESET_SIZE_EXCEEDED');
  assert.equal(wsHugeGet.result.json.workspace.revision, wsOnDisk.revision);
  assert.equal(wsHugeGet.result.json.workspace.activePresetId, 'oversized-test');
  assert.ok(wsHugeGet.result.json.workspace.presets.some((p) => p.id === 'oversized-test'));
  assert.ok(wsHugeGet.result.json.workspace.presets.every((p) => Array.isArray(p.blocks) && p.blocks.length === 0));
  assert.equal(wsHugeGet.result.json.compiled.overLimit, true);
  assert.equal(wsHugeGet.result.json.compiled.code, 'PRESET_SIZE_EXCEEDED');

  // User can still recover by selecting a valid preset with the real revision
  const wsRecoverSelect = mockRes();
  await handlers['/dsh-purge-tank/workspace'](
    mockReq({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { action: 'select-preset', presetId: 'dev-compact', expectedRevision: wsHugeGet.result.json.workspace.revision },
    }),
    wsRecoverSelect,
  );
  assert.equal(wsRecoverSelect.result.status, 200);
  assert.equal(wsRecoverSelect.result.json.workspace.activePresetId, 'dev-compact');
  assert.equal(wsRecoverSelect.result.json.compiled.overLimit, false);

  // File > MAX_WORKSPACE_BYTES (2 MiB) is rejected by statSync BEFORE readFileSync/JSON.parse
  const fd = fs.openSync(getWorkspacePath(home), 'w');
  try {
    fs.ftruncateSync(fd, MAX_WORKSPACE_BYTES + 4096);
  } finally {
    fs.closeSync(fd);
  }
  const wsTooBigGet = mockRes();
  await handlers['/dsh-purge-tank/workspace'](mockReq(), wsTooBigGet);
  assert.equal(wsTooBigGet.result.status, 200);
  assert.equal(wsTooBigGet.result.json.ok, true);
  assert.equal(wsTooBigGet.result.json.workspaceError.code, 'WORKSPACE_SIZE_EXCEEDED');
  assert.equal(wsTooBigGet.result.json.workspace.revision, null);
  assert.deepEqual(wsTooBigGet.result.json.workspace.presets, []);
  assert.equal(wsTooBigGet.result.json.compiled.overLimit, true);
  assert.equal(wsTooBigGet.result.json.compiled.code, 'WORKSPACE_SIZE_EXCEEDED');
});

function makeTestRepoFiles(dir, { version = '2.2.2', dshTarget = '0.2.2-rc.5' } = {}) {
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'prompts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'locale'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'dsh-purge-tank',
    version,
    dshTarget,
    exports: { '.': './lib/plugin.mjs', './client': './client.js' },
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
  }));
  fs.writeFileSync(path.join(dir, 'lib/plugin.mjs'), `export const name = "dsh-purge-tank";\nexport const inject = ["systemPrompt"];\nexport const VERSION = ${JSON.stringify(version)};\nexport function apply() {}\n`);
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), 'plugins:\n  dsh-purge-tank:\n    enabled: false\n');
  fs.writeFileSync(path.join(dir, 'locale/zh.json'), JSON.stringify({ meta: { title: 't', description: 'd' } }));
  fs.writeFileSync(path.join(dir, 'locale/en.json'), JSON.stringify({ meta: { title: 't', description: 'd' } }));
  fs.writeFileSync(path.join(dir, 'icon.svg'), '<svg></svg>');
  fs.writeFileSync(path.join(dir, 'prompts/blocks.json'), JSON.stringify({
    blocks: [{ id: 'identity', title: 't', category: 'persona', slot: 'head', order: 10, content: 'hi' }],
  }));
  fs.writeFileSync(path.join(dir, 'client.js'), "window.__ModuleLoader__.load({ id: 'dsh-purge-tank', factory() {} });\n");
}

function makeTarGz(entries) {
  const chunks = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    const data = entry.type === '5' ? Buffer.alloc(0) : Buffer.from(entry.content ?? '', 'utf8');
    header.write(entry.name, 0, 100, 'utf8');
    header.write((entry.type === '5' ? 0o755 : 0o644).toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header[156] = (entry.type || '0').charCodeAt(0);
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
  return zlib.gzipSync(Buffer.concat(chunks));
}

async function pollOpById(handlers, opId) {
  for (let i = 0; i < 80; i += 1) {
    const res = mockRes();
    await handlers['/dsh-purge-tank/update'](
      mockReq({ url: `/dsh-purge-tank/update?opId=${encodeURIComponent(opId)}` }),
      res,
    );
    const op = res.result.json?.update?.operation;
    if (op && op.opId === opId && op.status !== 'running') {
      return res.result.json;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out polling opId=${opId}`);
}

test('web-api GET/POST /dsh-purge-tank/update 与 status.update 完整流转', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-web-upd-'));
  const fakeRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-web-repo-'));
  makeTestRepoFiles(fakeRepo, { version: '2.2.2', dshTarget: '0.2.2-rc.5' });
  execFileSync('git', ['init', '-b', 'main'], { cwd: fakeRepo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: fakeRepo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Tester'], { cwd: fakeRepo, stdio: 'pipe' });
  execFileSync('git', ['add', '.'], { cwd: fakeRepo, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: fakeRepo, stdio: 'pipe' });

  const commitSha = 'a'.repeat(40);
  let remoteVersion = '2.4.0';
  let remoteTarget = '0.2.2-rc.5';
  const fetchImpl = async (url) => {
    if (url.includes('/commits/main')) {
      return { ok: true, status: 200, url, json: async () => ({ sha: commitSha }) };
    }
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({
        name: 'dsh-purge-tank',
        version: remoteVersion,
        dshTarget: remoteTarget,
      }),
    };
  };

  const handlers = createWebApiHandlers({
    home,
    version: '2.2.2',
    updateOptions: {
      repoRoot: fakeRepo,
      fetchImpl,
      installedDshVersion: '0.2.2-rc.5',
    },
  });

  // 1. status includes update summary
  const resStatus = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq(), resStatus);
  assert.equal(resStatus.result.status, 200);
  assert.equal(resStatus.result.json.update.currentVersion, '2.2.2');
  assert.equal(resStatus.result.json.update.checkIntervalHours, 24);
  assert.equal(resStatus.result.json.update.lastStatus, 'idle');

  // 2. GET /dsh-purge-tank/update returns flat operation field (no activeOp/lastOp)
  const resGetUpd = mockRes();
  await handlers['/dsh-purge-tank/update'](mockReq(), resGetUpd);
  assert.equal(resGetUpd.result.status, 200);
  assert.equal(resGetUpd.result.json.ok, true);
  assert.equal(resGetUpd.result.json.update.installMode, 'git');
  assert.equal('activeOp' in resGetUpd.result.json.update, false);
  assert.equal('lastOp' in resGetUpd.result.json.update, false);
  assert.equal(resGetUpd.result.json.update.operation, null);

  // 3. POST check
  const resCheck = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'check', force: true } }),
    resCheck,
  );
  assert.equal(resCheck.result.status, 200);
  assert.equal(resCheck.result.json.checked, true);
  assert.equal(resCheck.result.json.update.latestVersion, '2.4.0');
  assert.equal(resCheck.result.json.update.showBadge, true);

  // 4. POST set-policy valid & invalid
  const resPolicyOk = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'set-policy', checkIntervalHours: 12 } }),
    resPolicyOk,
  );
  assert.equal(resPolicyOk.result.status, 200);
  assert.equal(resPolicyOk.result.json.update.checkIntervalHours, 12);

  const resPolicyBad = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'set-policy', checkIntervalHours: 5 } }),
    resPolicyBad,
  );
  assert.equal(resPolicyBad.result.status, 400);

  // 5. POST ignore / unignore
  const resIgnore = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'ignore', version: '2.4.0' } }),
    resIgnore,
  );
  assert.equal(resIgnore.result.status, 200);
  assert.equal(resIgnore.result.json.update.showBadge, false);

  const resUnignore = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'ignore', version: '' } }),
    resUnignore,
  );
  assert.equal(resUnignore.result.status, 200);
  assert.equal(resUnignore.result.json.update.showBadge, true);

  // 6. POST apply -> 409 on incompatible dshTarget
  remoteTarget = '0.9.9';
  const resIncompat = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'apply' } }),
    resIncompat,
  );
  assert.equal(resIncompat.result.status, 409);
  assert.equal(resIncompat.result.json.code, 'INCOMPATIBLE_TARGET');

  // 7. POST apply -> 200 up-to-date when remote matches current
  remoteTarget = '0.2.2-rc.5';
  remoteVersion = '2.2.2';
  const resUpToDate = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'apply' } }),
    resUpToDate,
  );
  assert.equal(resUpToDate.result.status, 200);
  assert.equal(resUpToDate.result.json.applied, false);
  assert.equal(resUpToDate.result.json.reason, 'up-to-date');

  // 8. POST apply { async: true } -> 202 with immediate running operation
  const resAsync = mockRes();
  await handlers['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'apply', async: true } }),
    resAsync,
  );
  assert.equal(resAsync.result.status, 202);
  assert.equal(resAsync.result.json.ok, true);
  assert.equal(resAsync.result.json.started, true);
  assert.ok(resAsync.result.json.opId);
  assert.equal(resAsync.result.json.update.operation.opId, resAsync.result.json.opId);
  assert.equal(resAsync.result.json.update.operation.status, 'running');
  const settled = await pollOpById(handlers, resAsync.result.json.opId);
  assert.equal(settled.update.operation.status, 'noop');
  assert.equal(settled.update.operation.reason, 'up-to-date');
});

test('web-api 端到端按 opId 轮询：覆盖成功（tarball）、拒绝（409 脏工作区）与失败（网络错误）三种终态', async () => {
  // (a) Success via tarball async polling
  const homeOk = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-poll-ok-'));
  const parentOk = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-poll-ok-dir-'));
  const installOk = path.join(parentOk, 'dsh-purge-tank');
  makeTestRepoFiles(installOk, { version: '2.2.2', dshTarget: '0.2.2-rc.5' });

  const shaOk = 'b'.repeat(40);
  const stageTarSource = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-poll-tar-src-'));
  makeTestRepoFiles(stageTarSource, { version: '2.4.0', dshTarget: '0.2.2-rc.5' });
  const tarEntries = [{ name: `pkg-${shaOk}/`, type: '5' }];
  for (const rel of ['package.json', 'lib/plugin.mjs', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg', 'prompts/blocks.json', 'client.js']) {
    tarEntries.push({ name: `pkg-${shaOk}/${rel}`, type: '0', content: fs.readFileSync(path.join(stageTarSource, rel), 'utf8') });
  }
  const tarGz = makeTarGz(tarEntries);

  let mode = 'success';
  const fetchImpl = async (url) => {
    if (mode === 'fail') throw new Error('ECONNRESET');
    if (url.includes('/commits/main')) return { ok: true, status: 200, url, json: async () => ({ sha: shaOk }) };
    if (url.includes('releases/latest')) return { ok: false, status: 404, url };
    if (url.includes('codeload.github.com')) return new Response(tarGz, { status: 200 });
    return {
      ok: true,
      status: 200,
      url,
      json: async () => ({ name: 'dsh-purge-tank', version: '2.4.0', dshTarget: '0.2.2-rc.5' }),
    };
  };

  const hOk = createWebApiHandlers({
    home: homeOk,
    version: '2.2.2',
    updateOptions: { repoRoot: installOk, fetchImpl, installedDshVersion: '0.2.2-rc.5' },
  });

  const startOk = mockRes();
  await hOk['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'apply', async: true } }),
    startOk,
  );
  assert.equal(startOk.result.status, 202);
  const opIdOk = startOk.result.json.opId;
  assert.equal(startOk.result.json.update.operation.status, 'running');

  const pollOk = await pollOpById(hOk, opIdOk);
  assert.equal(pollOk.update.operation.status, 'succeeded');
  assert.equal(pollOk.update.operation.method, 'tarball');
  assert.equal(pollOk.update.operation.fromVersion, '2.2.2');
  assert.equal(pollOk.update.operation.toVersion, '2.4.0');
  assert.equal(pollOk.update.operation.applied, true);
  assert.equal(pollOk.update.operation.needsRestart, true);

  // (b) Refusal (409 DIRTY_WORKTREE) on separate dirty git repo
  const homeDirty = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-poll-dirty-'));
  const dirtyRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-poll-dirty-repo-'));
  makeTestRepoFiles(dirtyRepo, { version: '2.2.2', dshTarget: '0.2.2-rc.5' });
  execFileSync('git', ['init', '-b', 'main'], { cwd: dirtyRepo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dirtyRepo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Tester'], { cwd: dirtyRepo, stdio: 'pipe' });
  execFileSync('git', ['add', '.'], { cwd: dirtyRepo, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dirtyRepo, stdio: 'pipe' });
  fs.writeFileSync(path.join(dirtyRepo, 'client.js'), '// dirty\n');

  const hDirty = createWebApiHandlers({
    home: homeDirty,
    version: '2.2.2',
    updateOptions: { repoRoot: dirtyRepo, fetchImpl, installedDshVersion: '0.2.2-rc.5' },
  });
  const startDirty = mockRes();
  await hDirty['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'apply', async: true } }),
    startDirty,
  );
  assert.equal(startDirty.result.status, 202);
  const opIdDirty = startDirty.result.json.opId;
  const pollDirty = await pollOpById(hDirty, opIdDirty);
  assert.equal(pollDirty.update.operation.status, 'refused');
  assert.equal(pollDirty.update.operation.code, 'DIRTY_WORKTREE');
  assert.equal(pollDirty.update.operation.applied, false);

  // (c) Failure (502 CHECK_FAILED)
  mode = 'fail';
  const startFail = mockRes();
  await hDirty['/dsh-purge-tank/update'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'apply', async: true } }),
    startFail,
  );
  assert.equal(startFail.result.status, 202);
  const opIdFail = startFail.result.json.opId;
  const pollFail = await pollOpById(hDirty, opIdFail);
  assert.equal(pollFail.update.operation.status, 'failed');
  assert.equal(pollFail.update.operation.code, 'CHECK_FAILED');
  assert.equal(pollFail.update.operation.applied, false);
  assert.ok(pollFail.update.operation.error);

  // Polling earlier opId still returns exact earlier record
  const replayOk = await pollOpById(hOk, opIdOk);
  assert.equal(replayOk.update.operation.opId, opIdOk);
  assert.equal(replayOk.update.operation.status, 'succeeded');

  // Unknown ?opId= returns not_found (OP_NOT_FOUND) instead of falling back to an unrelated operation
  const unknownRes = mockRes();
  await hOk['/dsh-purge-tank/update'](
    mockReq({ url: '/dsh-purge-tank/update?opId=nonexistent-op-123' }),
    unknownRes,
  );
  assert.equal(unknownRes.result.status, 200);
  assert.equal(unknownRes.result.json.update.operation.opId, 'nonexistent-op-123');
  assert.equal(unknownRes.result.json.update.operation.status, 'not_found');
  assert.equal(unknownRes.result.json.update.operation.code, 'OP_NOT_FOUND');
});
