import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createWebApiHandlers } from '../lib/web-api.mjs';
import { applyProfile, readRuntimeState } from '../lib/profiles.mjs';

function mockReq({ method = 'GET', headers = {}, body = null, remoteAddress = '127.0.0.1' } = {}) {
  const chunks = body === null ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const req = Readable.from(chunks);
  req.method = method;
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

test('web-api 安全校验：拒绝 cross-site 与非 JSON POST', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-web-'));
  const handlers = createWebApiHandlers({ home, version: '2.2.1' });

  const resCross = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ headers: { 'sec-fetch-site': 'cross-site' } }), resCross);
  assert.equal(resCross.result.status, 403);

  const resOrigin = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ headers: { origin: 'http://evil.com', host: '127.0.0.1:43120' } }), resOrigin);
  assert.equal(resOrigin.result.status, 403);

  const resRemote = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq({ remoteAddress: '192.168.1.50' }), resRemote);
  assert.equal(resRemote.result.status, 403);

  const resNotJson = mockRes();
  await handlers['/dsh-purge-tank/config'](mockReq({ method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }), resNotJson);
  assert.equal(resNotJson.result.status, 415);
});

test('web-api GET/POST status, config, prompt 完整流转', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-web2-'));
  applyProfile('default', home);
  const handlers = createWebApiHandlers({ home, version: '2.2.1' });

  const resGet = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq(), resGet);
  assert.equal(resGet.result.status, 200);
  assert.equal(resGet.result.json.version, '2.2.1');
  assert.equal(resGet.result.json.prompt.matchedProfile, 'default');

  const resCfg = mockRes();
  await handlers['/dsh-purge-tank/config'](
    mockReq({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { anchor: false } }),
    resCfg,
  );
  assert.equal(resCfg.result.status, 200);
  assert.equal(readRuntimeState(home).anchor, false);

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
  // previewOnly 不得改写磁盘文件
  const resAfterPreview = mockRes();
  await handlers['/dsh-purge-tank/status'](mockReq(), resAfterPreview);
  assert.equal(resAfterPreview.result.json.prompt.matchedProfile, 'default');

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
