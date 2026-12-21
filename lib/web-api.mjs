import {
  applyProfile,
  buildCustomPrompt,
  getDshHome,
  listProfiles,
  readCurrentPrompt,
  readRecentAudit,
  readRuntimeState,
  saveCurrentPrompt,
  writeRuntimeState,
} from './profiles.mjs';
import {
  MAX_PRESET_BYTES,
  assertExpectedRevision,
  compilePreset,
  compilePresetSafe,
  deletePreset,
  duplicatePreset,
  getActiveCompiled,
  importPresetJson,
  importRawPromptAsPreset,
  readWorkspace,
  resetBuiltinPreset,
  savePreset,
  selectPreset,
  updateVariables,
  withWorkspaceLock,
} from './composer.mjs';
import {
  normalizeSessionId,
  readSessionSwitches,
  setSessionSwitch,
} from './session-switch.mjs';
import {
  applyUpdate,
  checkForUpdates,
  getUpdateSnapshot,
  getUpdateSummary,
  setIgnoredVersion,
  setUpdatePolicy,
  startBackgroundUpdate,
} from './updater.mjs';

const MAX_BODY_BYTES = 512 * 1024;
const MAX_PROMPT_BYTES = 256 * 1024;
const ALLOWED_CONFIG_KEYS = ['injectPrompt', 'anchor', 'stripIdentity', 'stripWebUntrusted'];
const VALID_PROMPT_MODES = new Set(['modular', 'raw-file']);
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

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

export function parseAuthorityHost(hostHeader) {
  const raw = String(hostHeader || '').trim();
  if (!raw || /[\s@/?#]/.test(raw)) return null;
  if (raw.startsWith('[')) {
    const closeIdx = raw.indexOf(']');
    if (closeIdx < 0) return null;
    const hostname = raw.slice(0, closeIdx + 1).toLowerCase();
    const rest = raw.slice(closeIdx + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return null;
    const port = rest ? rest.slice(1) : '';
    if (port && (Number(port) < 1 || Number(port) > 65535)) return null;
    return { authority: raw.toLowerCase(), hostname, port };
  }
  const firstColon = raw.indexOf(':');
  const lastColon = raw.lastIndexOf(':');
  if (firstColon !== lastColon) {
    // Unbracketed IPv6 literal (e.g. ::1)
    return { authority: raw.toLowerCase(), hostname: raw.toLowerCase(), port: '' };
  }
  if (firstColon >= 0) {
    const hostname = raw.slice(0, firstColon).toLowerCase();
    const port = raw.slice(firstColon + 1);
    if (!hostname || !/^\d{1,5}$/.test(port)) return null;
    if (Number(port) < 1 || Number(port) > 65535) return null;
    return { authority: raw.toLowerCase(), hostname, port };
  }
  return { authority: raw.toLowerCase(), hostname: raw.toLowerCase(), port: '' };
}

export function allowPluginRequest(req, res, { requireJson = false } = {}) {
  if (!isLoopbackRemote(req)) {
    sendJson(res, 403, { ok: false, error: 'Forbidden: loopback only' });
    return false;
  }

  const site = headerValue(req, 'sec-fetch-site').trim().toLowerCase();
  if (site && site !== 'same-origin' && site !== 'none') {
    sendJson(res, 403, { ok: false, error: 'Forbidden: untrusted fetch site' });
    return false;
  }

  const hostRaw = headerValue(req, 'host').trim();
  if (hostRaw) {
    const parsedHost = parseAuthorityHost(hostRaw);
    if (!parsedHost || !LOOPBACK_HOSTNAMES.has(parsedHost.hostname)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: non-loopback host' });
      return false;
    }
  }

  const origin = headerValue(req, 'origin').trim();
  if (origin === 'null') {
    sendJson(res, 403, { ok: false, error: 'Forbidden: null origin' });
    return false;
  }
  if (origin) {
    let originUrl;
    try {
      originUrl = new URL(origin);
    } catch {
      sendJson(res, 403, { ok: false, error: 'Forbidden: invalid origin' });
      return false;
    }
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
      sendJson(res, 403, { ok: false, error: 'Forbidden: untrusted origin protocol' });
      return false;
    }
    if (!LOOPBACK_HOSTNAMES.has(originUrl.hostname.toLowerCase())) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: non-loopback origin' });
      return false;
    }
    if (!hostRaw || originUrl.host.toLowerCase() !== hostRaw.toLowerCase()) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: origin mismatch' });
      return false;
    }
  }

  if (requireJson) {
    const ct = headerValue(req, 'content-type');
    const mediaType = ct.split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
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

function buildStatusPayload({ home, version, getFlags, getTelemetry, updateOptions, listSessions }) {
  const flags = getFlags();
  const prompt = readCurrentPrompt(home);
  const recentAudit = readRecentAudit(home, 15);
  const lastLoad = [...recentAudit].reverse().find((e) => e.event === 'plugin-load') || null;
  const lastAssemble = [...recentAudit].reverse().find((e) => e.event === 'assemble-applied') || null;
  const telemetry = typeof getTelemetry === 'function' ? getTelemetry() : {};
  let activePreset = null;
  try {
    const compiled = getActiveCompiled(home);
    activePreset = {
      id: compiled.presetId,
      name: compiled.presetName,
      builtin: compiled.builtin,
      stats: compiled.stats,
    };
  } catch { /* ignore */ }
  let update = null;
  try {
    update = getUpdateSummary(home, updateOptions);
  } catch { /* ignore */ }

  return {
    ok: true,
    version,
    dshHome: getDshHome(home),
    flags: {
      promptMode: 'raw-file',
      stripWebUntrusted: false,
      ...flags,
    },
    prompt: {
      exists: prompt.exists,
      path: prompt.path,
      bytes: prompt.bytes,
      chars: prompt.chars,
      sha256: prompt.sha256,
      matchedProfile: prompt.matchedProfile,
    },
    activePreset,
    update,
    sessions: {
      enabledIds: typeof listSessions === 'function' ? listSessions() : readSessionSwitches(home).ids,
    },
    lastSnapshot: Array.isArray(telemetry?.snapshot) ? telemetry.snapshot : [],
    lastLoad,
    lastAssemble,
    recentAudit: recentAudit.slice(-8),
  };
}

const WORKSPACE_MUTATION_ACTIONS = new Set([
  'select-preset',
  'save-preset',
  'duplicate-preset',
  'delete-preset',
  'reset-preset',
  'update-variables',
  'import-preset',
  'import-raw-prompt',
  'sync-to-file',
]);

function makeOverLimitWorkspaceResponse(promptMode, code, message) {
  return {
    ok: true,
    promptMode,
    workspaceError: { code, message },
    workspace: {
      version: 1,
      revision: null,
      activePresetId: '',
      variables: {},
      presets: [],
    },
    compiled: {
      presetId: '',
      presetName: '',
      overLimit: true,
      code,
      error: message,
      headText: '',
      tailText: '',
      subagentText: '',
      stats: {
        enabledBlocks: 0,
        totalBlocks: 0,
        headChars: 0,
        tailChars: 0,
        subagentChars: 0,
        totalChars: 0,
        estTokens: 0,
      },
    },
  };
}

function buildWorkspacePayload({ home, getFlags }) {
  const flags = getFlags();
  const promptMode = flags.promptMode || 'raw-file';
  let workspace;
  try {
    workspace = readWorkspace(home);
  } catch (err) {
    if (err?.code === 'WORKSPACE_SIZE_EXCEEDED' || err?.code === 'PRESET_SIZE_EXCEEDED') {
      return makeOverLimitWorkspaceResponse(promptMode, err.code, String(err?.message || err));
    }
    throw err;
  }
  const active = workspace.presets.find((p) => p.id === workspace.activePresetId) || workspace.presets[0];
  const compiled = compilePresetSafe(active, workspace.variables);
  if (compiled.overLimit) {
    return {
      ok: true,
      promptMode,
      workspaceError: {
        code: compiled.code || 'PRESET_SIZE_EXCEEDED',
        message: compiled.error || 'Compiled preset exceeds size limit',
      },
      workspace: {
        version: workspace.version,
        revision: workspace.revision,
        activePresetId: workspace.activePresetId,
        variables: workspace.variables,
        presets: workspace.presets.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          builtin: p.builtin,
          blocks: [],
        })),
      },
      compiled: {
        presetId: active.id,
        presetName: active.name,
        ...compiled,
      },
    };
  }
  return {
    ok: true,
    promptMode,
    workspace,
    compiled: {
      presetId: active.id,
      presetName: active.name,
      ...compiled,
    },
  };
}

export function createWebApiHandlers({ home, version = '2.2.2', getFlags, getTelemetry, updateOptions, isSessionEnabled, listSessions } = {}) {
  const resolvedHome = getDshHome(home);
  const flagsFn = typeof getFlags === 'function'
    ? getFlags
    : () => ({
        enabled: true,
        injectPrompt: true,
        anchor: true,
        stripIdentity: true,
        stripWebUntrusted: false,
        promptMode: 'raw-file',
        ...readRuntimeState(resolvedHome),
      });
  const baseUpdateOpts = {
    currentVersion: version,
    ...updateOptions,
    canAcknowledgeRestart: Boolean(updateOptions?.canAcknowledgeRestart),
  };

  return {
    '/dsh-purge-tank/status': async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { allow: 'GET' });
        res.end();
        return;
      }
      if (!allowPluginRequest(req, res)) return;
      sendJson(res, 200, buildStatusPayload({
        home: resolvedHome,
        version,
        getFlags: flagsFn,
        getTelemetry,
        updateOptions: baseUpdateOpts,
        listSessions,
      }));
    },

    '/dsh-purge-tank/session': async (req, res) => {
      if (req.method === 'GET') {
        if (!allowPluginRequest(req, res)) return;
        let requestedSessionId = '';
        if (typeof req?.url === 'string' && req.url.includes('?')) {
          try {
            const parsedUrl = new URL(req.url, 'http://127.0.0.1');
            requestedSessionId = parsedUrl.searchParams.get('sessionId') || '';
          } catch { /* ignore */ }
        }
        if (!requestedSessionId) {
          sendJson(res, 200, {
            ok: true,
            sessions: { enabledIds: typeof listSessions === 'function' ? listSessions() : readSessionSwitches(resolvedHome).ids },
          });
          return;
        }
        const id = normalizeSessionId(requestedSessionId);
        if (!id) {
          sendJson(res, 400, { ok: false, error: 'Invalid sessionId' });
          return;
        }
        const enabled = typeof isSessionEnabled === 'function'
          ? Boolean(isSessionEnabled(id))
          : readSessionSwitches(resolvedHome).ids.includes(id);
        sendJson(res, 200, { ok: true, sessionId: id, enabled, sessions: { enabledIds: readSessionSwitches(resolvedHome).ids } });
        return;
      }
      if (req.method === 'POST') {
        if (!allowPluginRequest(req, res, { requireJson: true })) return;
        try {
          const body = await readJsonBody(req);
          const id = normalizeSessionId(body?.sessionId);
          if (!id) {
            sendJson(res, 400, { ok: false, error: 'Invalid sessionId' });
            return;
          }
          if (typeof body?.enabled !== 'boolean') {
            sendJson(res, 400, { ok: false, error: 'Field "enabled" must be boolean' });
            return;
          }
          const state = setSessionSwitch(resolvedHome, id, body.enabled);
          sendJson(res, 200, { ok: true, sessionId: state.sessionId, enabled: state.enabled, sessions: { enabledIds: state.ids } });
        } catch (err) {
          sendJson(res, err?.status || 400, { ok: false, error: String(err?.message || err) });
        }
        return;
      }
      res.writeHead(405, { allow: 'GET, POST' });
      res.end();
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
          if (Object.hasOwn(body, key)) {
            if (typeof body[key] !== 'boolean') {
              sendJson(res, 400, { ok: false, error: `Field "${key}" must be boolean` });
              return;
            }
            patch[key] = body[key];
          }
        }
        if (Object.hasOwn(body, 'promptMode')) {
          if (!VALID_PROMPT_MODES.has(body.promptMode)) {
            sendJson(res, 400, { ok: false, error: 'Field "promptMode" must be "modular" or "raw-file"' });
            return;
          }
          patch.promptMode = body.promptMode;
        }
        writeRuntimeState(patch, resolvedHome);
        sendJson(res, 200, buildStatusPayload({
          home: resolvedHome,
          version,
          getFlags: flagsFn,
          getTelemetry,
          updateOptions: baseUpdateOpts,
          listSessions,
        }));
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

    '/dsh-purge-tank/workspace': async (req, res) => {
      if (req.method === 'GET') {
        if (!allowPluginRequest(req, res)) return;
        sendJson(res, 200, buildWorkspacePayload({ home: resolvedHome, getFlags: flagsFn }));
        return;
      }
      if (req.method === 'POST') {
        if (!allowPluginRequest(req, res, { requireJson: true })) return;
        try {
          const body = await readJsonBody(req);
          const action = String(body?.action || '');
          const activateModular = body?.activateModular === true;
          const expectedRevision = body?.expectedRevision;

          if (!WORKSPACE_MUTATION_ACTIONS.has(action)) {
            sendJson(res, 400, { ok: false, error: `Unsupported workspace action: ${action}` });
            return;
          }
          if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) || expectedRevision < 1) {
            sendJson(res, 400, {
              ok: false,
              code: 'MISSING_REVISION',
              error: 'Workspace expectedRevision must be a positive integer',
            });
            return;
          }

          if (action === 'select-preset') {
            selectPreset(body?.presetId, resolvedHome, { expectedRevision, requireRevision: true });
            if (activateModular) writeRuntimeState({ promptMode: 'modular' }, resolvedHome);
          } else if (action === 'save-preset') {
            savePreset(body?.preset, resolvedHome, { activate: body?.activate !== false, expectedRevision, requireRevision: true });
            if (activateModular) writeRuntimeState({ promptMode: 'modular' }, resolvedHome);
          } else if (action === 'duplicate-preset') {
            duplicatePreset(body?.sourceId, body?.name, resolvedHome, { activate: true, expectedRevision, requireRevision: true });
            if (activateModular) writeRuntimeState({ promptMode: 'modular' }, resolvedHome);
          } else if (action === 'delete-preset') {
            deletePreset(body?.presetId, resolvedHome, { expectedRevision, requireRevision: true });
          } else if (action === 'reset-preset') {
            resetBuiltinPreset(body?.presetId, resolvedHome, { expectedRevision, requireRevision: true });
          } else if (action === 'update-variables') {
            updateVariables(body?.variables, resolvedHome, { expectedRevision, requireRevision: true });
          } else if (action === 'import-preset') {
            importPresetJson(body?.payload, resolvedHome, { activate: true, expectedRevision, requireRevision: true });
            if (activateModular) writeRuntimeState({ promptMode: 'modular' }, resolvedHome);
          } else if (action === 'import-raw-prompt') {
            const raw = typeof body?.text === 'string' && body.text.trim()
              ? body.text
              : readCurrentPrompt(resolvedHome).text;
            importRawPromptAsPreset(raw, body?.name || '从 prompt-inject.md 拆分', resolvedHome, {
              activate: true,
              expectedRevision,
              requireRevision: true,
            });
            if (activateModular) writeRuntimeState({ promptMode: 'modular' }, resolvedHome);
          } else if (action === 'sync-to-file') {
            const prompt = withWorkspaceLock(resolvedHome, () => {
              const ws = readWorkspace(resolvedHome);
              assertExpectedRevision(ws, expectedRevision, { required: true });
              const active = ws.presets.find((p) => p.id === ws.activePresetId) || ws.presets[0];
              const compiled = compilePreset(active, ws.variables, { maxBytes: MAX_PRESET_BYTES, strict: true });
              if (!compiled.headText.trim()) {
                const err = new Error('Compiled head prompt is empty');
                err.status = 400;
                throw err;
              }
              return saveCurrentPrompt(compiled.headText, resolvedHome, `sync-${active.id}`);
            });
            sendJson(res, 200, { ...buildWorkspacePayload({ home: resolvedHome, getFlags: flagsFn }), syncedPrompt: prompt });
            return;
          }

          sendJson(res, 200, buildWorkspacePayload({ home: resolvedHome, getFlags: flagsFn }));
        } catch (err) {
          if (err?.status === 409 || err?.code === 'REVISION_CONFLICT') {
            sendJson(res, 409, {
              ...buildWorkspacePayload({ home: resolvedHome, getFlags: flagsFn }),
              ok: false,
              code: 'REVISION_CONFLICT',
              error: String(err?.message || err),
            });
            return;
          }
          sendJson(res, err?.status || 400, {
            ok: false,
            ...(err?.code ? { code: err.code } : {}),
            error: String(err?.message || err),
          });
        }
        return;
      }
      res.writeHead(405, { allow: 'GET, POST' });
      res.end();
    },

    '/dsh-purge-tank/update': async (req, res) => {
      if (req.method === 'GET') {
        if (!allowPluginRequest(req, res)) return;
        let requestedOpId = '';
        if (typeof req?.url === 'string' && req.url.includes('?')) {
          try {
            const parsedUrl = new URL(req.url, 'http://127.0.0.1');
            requestedOpId = parsedUrl.searchParams.get('opId') || '';
          } catch { /* ignore */ }
        }
        sendJson(res, 200, {
          ok: true,
          update: await getUpdateSnapshot(resolvedHome, { ...baseUpdateOpts, requestedOpId }),
        });
        return;
      }
      if (req.method === 'POST') {
        if (!allowPluginRequest(req, res, { requireJson: true })) return;
        try {
          const body = await readJsonBody(req);
          const action = String(body?.action || '');
          if (action === 'check') {
            const result = await checkForUpdates({
              ...baseUpdateOpts,
              home: resolvedHome,
              mode: 'manual',
              force: body?.force !== false,
            });
            sendJson(res, 200, result);
            return;
          }
          if (action === 'set-policy') {
            setUpdatePolicy({ checkIntervalHours: body?.checkIntervalHours }, resolvedHome);
            sendJson(res, 200, {
              ok: true,
              update: await getUpdateSnapshot(resolvedHome, baseUpdateOpts),
            });
            return;
          }
          if (action === 'ignore') {
            setIgnoredVersion(body?.version ?? '', resolvedHome);
            sendJson(res, 200, {
              ok: true,
              update: await getUpdateSnapshot(resolvedHome, baseUpdateOpts),
            });
            return;
          }
          if (action === 'apply') {
            if (body?.async === true) {
              const started = await startBackgroundUpdate(resolvedHome, baseUpdateOpts);
              if (!started.ok) {
                sendJson(res, started.status || 409, {
                  ok: false,
                  code: started.code || 'UPDATE_IN_FLIGHT',
                  error: started.error || 'Update already running',
                  update: started.update,
                });
                return;
              }
              sendJson(res, 202, started);
              return;
            }
            const result = await applyUpdate({
              ...baseUpdateOpts,
              home: resolvedHome,
            });
            if (!result.ok) {
              sendJson(res, result.status || 500, {
                ok: false,
                code: result.code || 'UPDATE_FAILED',
                error: result.error || 'Update failed',
                update: result.update,
              });
              return;
            }
            sendJson(res, 200, result);
            return;
          }
          sendJson(res, 400, { ok: false, error: `Unsupported update action: ${action}` });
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
