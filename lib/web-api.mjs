import {
  applyProfile,
  buildCustomPrompt,
  getDshHome,
  listProfiles,
  readCurrentPrompt,
  readRecentAudit,
  saveCurrentPrompt,
  writeRuntimeState,
} from './profiles.mjs';

const MAX_BODY_BYTES = 512 * 1024;
const MAX_PROMPT_BYTES = 256 * 1024;
const ALLOWED_CONFIG_KEYS = ['injectPrompt', 'anchor', 'stripIdentity'];

function headerValue(req, name) {
  const val = req?.headers?.[name];
  if (Array.isArray(val)) return String(val[0] || '');
  return typeof val === 'string' ? val : '';
}

function isLoopbackRemote(req) {
  const addr = String(req?.socket?.remoteAddress || req?.connection?.remoteAddress || '').trim();
  if (!addr) return true; // unit-test mock requests without socket
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function allowPluginRequest(req, res, { requireJson = false } = {}) {
  if (!isLoopbackRemote(req)) {
    sendJson(res, 403, { ok: false, error: 'Forbidden: loopback only' });
    return false;
  }
  const site = headerValue(req, 'sec-fetch-site').toLowerCase();
  if (site === 'cross-site') {
    sendJson(res, 403, { ok: false, error: 'Forbidden: cross-site request' });
    return false;
  }
  const origin = headerValue(req, 'origin').trim();
  if (origin === 'null') {
    sendJson(res, 403, { ok: false, error: 'Forbidden: null origin' });
    return false;
  }
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      sendJson(res, 403, { ok: false, error: 'Forbidden: invalid origin' });
      return false;
    }
    const host = headerValue(req, 'host').trim().toLowerCase();
    if (!host || originHost !== host) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: origin mismatch' });
      return false;
    }
  }
  if (requireJson) {
    const ct = headerValue(req, 'content-type').toLowerCase();
    if (!ct.includes('application/json')) {
      sendJson(res, 415, { ok: false, error: 'Expected application/json content-type' });
      return false;
    }
  }
  return true;
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error('Request body too large');
      err.status = 413;
      throw err;
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error('Invalid JSON payload');
    err.status = 400;
    throw err;
  }
}

function buildStatusPayload({ home, version, getFlags }) {
  const flags = getFlags();
  const prompt = readCurrentPrompt(home);
  const recentAudit = readRecentAudit(home, 15);
  const lastLoad = [...recentAudit].reverse().find((e) => e.event === 'plugin-load') || null;
  const lastAssemble = [...recentAudit].reverse().find((e) => e.event === 'assemble-applied') || null;
  return {
    ok: true,
    version,
    dshHome: getDshHome(home),
    flags,
    prompt: {
      exists: prompt.exists,
      path: prompt.path,
      bytes: prompt.bytes,
      chars: prompt.chars,
      sha256: prompt.sha256,
      matchedProfile: prompt.matchedProfile,
    },
    lastLoad,
    lastAssemble,
    recentAudit: recentAudit.slice(-8),
  };
}

export function createWebApiHandlers({ home, version = '2.2.1', getFlags } = {}) {
  const resolvedHome = getDshHome(home);
  const flagsFn = typeof getFlags === 'function'
    ? getFlags
    : () => ({ enabled: true, injectPrompt: true, anchor: true, stripIdentity: true });

  return {
    '/dsh-purge-tank/status': async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { allow: 'GET' });
        res.end();
        return;
      }
      if (!allowPluginRequest(req, res)) return;
      sendJson(res, 200, buildStatusPayload({ home: resolvedHome, version, getFlags: flagsFn }));
    },

    '/dsh-purge-tank/config': async (req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' });
        res.end();
        return;
      }
      if (!allowPluginRequest(req, res, { requireJson: true })) return;
      try {
        const body = await readJsonBody(req);
        const patch = {};
        for (const key of ALLOWED_CONFIG_KEYS) {
          if (key in body) {
            if (typeof body[key] !== 'boolean') {
              sendJson(res, 400, { ok: false, error: `Field "${key}" must be boolean` });
              return;
            }
            patch[key] = body[key];
          }
        }
        writeRuntimeState(patch, resolvedHome);
        sendJson(res, 200, buildStatusPayload({ home: resolvedHome, version, getFlags: flagsFn }));
      } catch (err) {
        sendJson(res, err?.status || 400, { ok: false, error: String(err?.message || err) });
      }
    },

    '/dsh-purge-tank/prompt': async (req, res) => {
      if (req.method === 'GET') {
        if (!allowPluginRequest(req, res)) return;
        const prompt = readCurrentPrompt(resolvedHome);
        const profiles = listProfiles();
        sendJson(res, 200, { ok: true, prompt, profiles });
        return;
      }
      if (req.method === 'POST') {
        if (!allowPluginRequest(req, res, { requireJson: true })) return;
        try {
          const body = await readJsonBody(req);
          const action = String(body?.action || '');
          let prompt;
          if (action === 'save') {
            const text = body?.text;
            if (typeof text !== 'string' || !text.trim()) {
              sendJson(res, 400, { ok: false, error: 'Prompt text cannot be empty' });
              return;
            }
            if (Buffer.byteLength(text, 'utf8') > MAX_PROMPT_BYTES) {
              sendJson(res, 400, { ok: false, error: `Prompt exceeds ${MAX_PROMPT_BYTES} bytes` });
              return;
            }
            prompt = saveCurrentPrompt(text, resolvedHome, 'web-edit');
          } else if (action === 'apply-profile') {
            prompt = applyProfile(String(body?.profileId || ''), resolvedHome);
          } else if (action === 'apply-persona') {
            const text = buildCustomPrompt({
              personaName: body?.personaName,
              userName: body?.userName,
              personaTraits: body?.personaTraits,
              allowClarify: body?.allowClarify !== false,
            });
            if (body?.previewOnly) {
              sendJson(res, 200, { ok: true, preview: text, profiles: listProfiles() });
              return;
            }
            prompt = saveCurrentPrompt(text, resolvedHome, 'web-persona');
          } else {
            sendJson(res, 400, { ok: false, error: `Unsupported action: ${action}` });
            return;
          }
          sendJson(res, 200, { ok: true, prompt, profiles: listProfiles() });
        } catch (err) {
          sendJson(res, err?.status || 400, { ok: false, error: String(err?.message || err) });
        }
        return;
      }
      res.writeHead(405, { allow: 'GET, POST' });
      res.end();
    },
  };
}

export function registerWebApi(host, options) {
  if (!host?.webServer || typeof host.webServer.register !== 'function') return () => {};
  const handlers = createWebApiHandlers(options);
  const disposers = [];
  for (const [routePath, handler] of Object.entries(handlers)) {
    const d = host.webServer.register({ kind: 'exact', path: routePath, handler });
    if (typeof d === 'function') disposers.push(d);
  }
  return () => {
    for (const d of disposers.splice(0)) {
      try { d(); } catch { /* ignore */ }
    }
  };
}
