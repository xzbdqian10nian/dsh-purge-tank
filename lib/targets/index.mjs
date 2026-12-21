import {
  compileForTarget,
  getTargetsRegistryPath,
  readTargetsRegistry,
  updateTargetsRegistry,
} from './common.mjs';
import {
  DEFAULT_CODEX_PROFILE,
  inspectCodexTarget,
  installCodexTarget,
  syncCodexTarget,
  uninstallCodexTarget,
  verifyCodexTarget,
} from './codex.mjs';
import {
  DEFAULT_AGY_PLUGIN_NAME,
  inspectAgyTarget,
  installAgyTarget,
  syncAgyTarget,
  uninstallAgyTarget,
  verifyAgyTarget,
} from './agy.mjs';

export const TARGET_NAMES = Object.freeze(['codex', 'agy']);

function makeError(message, status = 400, code = '') {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

export function resolveTargets(targetArg = 'all') {
  if (targetArg === 'all') {
    return [...TARGET_NAMES];
  }
  if (targetArg === 'codex' || targetArg === 'agy') {
    return [targetArg];
  }
  throw makeError(
    `Unknown target "${String(targetArg)}"; expected one of: codex, agy, all`,
    400,
    'UNKNOWN_TARGET',
  );
}

function inspectOneTarget(target, saved = {}, opts = {}) {
  if (target === 'codex') {
    return inspectCodexTarget({
      codexHome: opts.codexHome ?? saved.codexHome ?? undefined,
      profileName: opts.profileName ?? saved.profileName ?? undefined,
    });
  }
  return inspectAgyTarget({
    agyConfigDir: opts.agyConfigDir ?? saved.agyConfigDir ?? undefined,
    pluginName: opts.pluginName ?? saved.pluginName ?? undefined,
  });
}

function buildTargetSyncOptions(target, saved = {}, inspected = {}, opts = {}) {
  if (target === 'codex') {
    return {
      codexHome: opts.codexHome ?? saved.codexHome ?? undefined,
      mode: opts.mode ?? saved.mode ?? inspected.state?.mode ?? 'profile',
      profileName: opts.profileName ?? saved.profileName ?? inspected.profileName ?? DEFAULT_CODEX_PROFILE,
      installHooks: opts.installHooks ?? saved.installHooks ?? inspected.state?.installHooks ?? true,
      tailMode: opts.tailMode ?? saved.tailMode ?? inspected.state?.tailMode ?? 'per-turn',
      enabled: opts.enabled ?? saved.enabled ?? inspected.state?.enabled ?? true,
      dryRun: Boolean(opts.dryRun),
    };
  }
  return {
    agyConfigDir: opts.agyConfigDir ?? saved.agyConfigDir ?? undefined,
    pluginName: opts.pluginName ?? saved.pluginName ?? inspected.pluginName ?? DEFAULT_AGY_PLUGIN_NAME,
    installHooks: opts.installHooks ?? saved.installHooks ?? inspected.state?.installHooks ?? true,
    tailMode: opts.tailMode ?? saved.tailMode ?? inspected.state?.tailMode ?? 'per-turn',
    enabled: opts.enabled ?? saved.enabled ?? inspected.enabled ?? true,
    dryRun: Boolean(opts.dryRun),
  };
}

export function getTargetsStatus(targetArg = 'all', opts = {}) {
  const targets = resolveTargets(targetArg);
  const registryPath = getTargetsRegistryPath(opts.home);
  const reg = readTargetsRegistry(opts.home);
  const out = {};

  for (const target of targets) {
    const saved = reg.targets[target] || {};
    const live = inspectOneTarget(target, saved, opts);
    out[target] = {
      ...saved,
      installed: Boolean(live.installed),
      registryInstalled: Boolean(saved.installed),
      enabled: target === 'agy'
        ? Boolean(live.enabled)
        : (live.state ? Boolean(live.state.enabled) : Boolean(saved.enabled)),
      live,
    };
  }

  return {
    ok: true,
    registryPath,
    targets: out,
  };
}

export function installTargets(targetArg, opts = {}) {
  if (targetArg === undefined || targetArg === null || targetArg === '') {
    throw makeError('Target is required; expected one of: codex, agy, all', 400, 'MISSING_TARGET');
  }
  const targets = resolveTargets(targetArg);
  const explicitPresetId = opts.presetId ?? null;
  const compiled = compileForTarget({ home: opts.home, presetId: explicitPresetId });
  const results = {};

  for (const target of targets) {
    if (target === 'codex') {
      results.codex = installCodexTarget(compiled, {
        codexHome: opts.codexHome,
        mode: opts.mode ?? 'profile',
        profileName: opts.profileName ?? DEFAULT_CODEX_PROFILE,
        installHooks: opts.installHooks ?? true,
        tailMode: opts.tailMode ?? 'per-turn',
        enabled: opts.enabled ?? true,
        dryRun: Boolean(opts.dryRun),
      });
    } else {
      results.agy = installAgyTarget(compiled, {
        agyConfigDir: opts.agyConfigDir,
        pluginName: opts.pluginName ?? DEFAULT_AGY_PLUGIN_NAME,
        installHooks: opts.installHooks ?? true,
        tailMode: opts.tailMode ?? 'per-turn',
        enabled: opts.enabled ?? true,
        dryRun: Boolean(opts.dryRun),
      });
    }
  }

  if (!opts.dryRun) {
    const nowIso = new Date().toISOString();
    updateTargetsRegistry((reg) => {
      if (results.codex) {
        const r = results.codex;
        reg.targets.codex = {
          ...reg.targets.codex,
          installed: true,
          enabled: Boolean(r.enabled),
          presetId: explicitPresetId,
          mode: r.mode,
          profileName: r.profileName,
          installHooks: Boolean(r.installHooks),
          tailMode: r.tailMode,
          codexHome: opts.codexHome ? r.codexHome : null,
          lastSyncedAt: nowIso,
          lastSyncedPresetId: compiled.presetId,
          lastSyncedSha256: compiled.sha256,
        };
      }
      if (results.agy) {
        const r = results.agy;
        reg.targets.agy = {
          ...reg.targets.agy,
          installed: true,
          enabled: Boolean(r.enabled),
          presetId: explicitPresetId,
          pluginName: r.pluginName,
          installHooks: Boolean(r.installHooks),
          tailMode: r.tailMode,
          agyConfigDir: opts.agyConfigDir ? r.agyConfigDir : null,
          lastSyncedAt: nowIso,
          lastSyncedPresetId: compiled.presetId,
          lastSyncedSha256: compiled.sha256,
        };
      }
      return reg;
    }, opts.home);
  }

  return {
    ok: true,
    dryRun: Boolean(opts.dryRun),
    presetId: compiled.presetId,
    results,
  };
}

export function syncTargets(targetArg = 'all', opts = {}) {
  const requested = resolveTargets(targetArg);
  const isAll = targetArg === undefined || targetArg === null || targetArg === 'all';
  const reg = readTargetsRegistry(opts.home);

  const inspectedMap = {};
  const toSync = [];
  for (const target of requested) {
    const saved = reg.targets[target] || {};
    const inspected = inspectOneTarget(target, saved, opts);
    inspectedMap[target] = inspected;
    const isInstalled = Boolean(saved.installed || inspected.installed);
    if (isInstalled) {
      toSync.push(target);
    } else if (!isAll) {
      if (opts.installIfMissing) {
        toSync.push(target);
      } else {
        throw makeError(
          `Target "${target}" is not installed; run "dsh-tank target install ${target}" first`,
          400,
          'TARGET_NOT_INSTALLED',
        );
      }
    }
  }

  if (toSync.length === 0) {
    return {
      ok: true,
      dryRun: Boolean(opts.dryRun),
      skipped: true,
      reason: 'No installed targets',
      results: {},
    };
  }

  const hasExplicitPreset = opts.presetId !== undefined && opts.presetId !== null;
  const compiledCache = new Map();
  const getCompiled = (presetId) => {
    const key = presetId ?? '__active__';
    if (!compiledCache.has(key)) {
      compiledCache.set(key, compileForTarget({ home: opts.home, presetId }));
    }
    return compiledCache.get(key);
  };

  const results = {};
  const compiledByTarget = {};

  for (const target of toSync) {
    const saved = reg.targets[target] || {};
    const inspected = inspectedMap[target];
    const effectivePresetId = hasExplicitPreset ? opts.presetId : (saved.presetId ?? null);
    const compiled = getCompiled(effectivePresetId);
    compiledByTarget[target] = compiled;

    const targetOpts = buildTargetSyncOptions(target, saved, inspected, opts);
    if (target === 'codex') {
      results.codex = syncCodexTarget(compiled, targetOpts);
    } else {
      results.agy = syncAgyTarget(compiled, targetOpts);
    }
  }

  if (!opts.dryRun) {
    const nowIso = new Date().toISOString();
    updateTargetsRegistry((nextReg) => {
      if (results.codex) {
        const r = results.codex;
        const compiled = compiledByTarget.codex;
        nextReg.targets.codex = {
          ...nextReg.targets.codex,
          installed: true,
          enabled: Boolean(r.enabled),
          presetId: hasExplicitPreset ? opts.presetId : (nextReg.targets.codex.presetId ?? null),
          mode: r.mode,
          profileName: r.profileName,
          installHooks: Boolean(r.installHooks),
          tailMode: r.tailMode,
          codexHome: opts.codexHome ? r.codexHome : (nextReg.targets.codex.codexHome ?? null),
          lastSyncedAt: nowIso,
          lastSyncedPresetId: compiled.presetId,
          lastSyncedSha256: compiled.sha256,
        };
      }
      if (results.agy) {
        const r = results.agy;
        const compiled = compiledByTarget.agy;
        nextReg.targets.agy = {
          ...nextReg.targets.agy,
          installed: true,
          enabled: Boolean(r.enabled),
          presetId: hasExplicitPreset ? opts.presetId : (nextReg.targets.agy.presetId ?? null),
          pluginName: r.pluginName,
          installHooks: Boolean(r.installHooks),
          tailMode: r.tailMode,
          agyConfigDir: opts.agyConfigDir ? r.agyConfigDir : (nextReg.targets.agy.agyConfigDir ?? null),
          lastSyncedAt: nowIso,
          lastSyncedPresetId: compiled.presetId,
          lastSyncedSha256: compiled.sha256,
        };
      }
      return nextReg;
    }, opts.home);
  }

  return {
    ok: true,
    dryRun: Boolean(opts.dryRun),
    skipped: false,
    results,
  };
}

export function setTargetsEnabled(targetArg = 'all', enabled, opts = {}) {
  const res = syncTargets(targetArg, { ...opts, enabled: Boolean(enabled) });
  return {
    ...res,
    enabled: Boolean(enabled),
  };
}

export function uninstallTargets(targetArg = 'all', opts = {}) {
  const targets = resolveTargets(targetArg);
  const reg = readTargetsRegistry(opts.home);
  const results = {};

  for (const target of targets) {
    const saved = reg.targets[target] || {};
    if (target === 'codex') {
      results.codex = uninstallCodexTarget({
        codexHome: opts.codexHome ?? saved.codexHome ?? undefined,
        profileName: opts.profileName ?? saved.profileName ?? undefined,
        dryRun: Boolean(opts.dryRun),
      });
    } else {
      results.agy = uninstallAgyTarget({
        agyConfigDir: opts.agyConfigDir ?? saved.agyConfigDir ?? undefined,
        pluginName: opts.pluginName ?? saved.pluginName ?? undefined,
        dryRun: Boolean(opts.dryRun),
      });
    }
  }

  if (!opts.dryRun) {
    updateTargetsRegistry((nextReg) => {
      for (const target of targets) {
        nextReg.targets[target] = {
          ...nextReg.targets[target],
          installed: false,
          lastSyncedSha256: null,
          lastSyncedPresetId: null,
          lastSyncedAt: null,
        };
      }
      return nextReg;
    }, opts.home);
  }

  return {
    ok: true,
    dryRun: Boolean(opts.dryRun),
    results,
  };
}

export function verifyTargets(targetArg = 'all', opts = {}) {
  const requested = resolveTargets(targetArg);
  const isAll = targetArg === undefined || targetArg === null || targetArg === 'all';
  const reg = readTargetsRegistry(opts.home);

  let toVerify = requested;
  if (isAll) {
    const installed = requested.filter((target) => {
      const saved = reg.targets[target] || {};
      const inspected = inspectOneTarget(target, saved, opts);
      return Boolean(saved.installed || inspected.installed);
    });
    if (installed.length > 0) {
      toVerify = installed;
    }
  }

  const results = {};
  for (const target of toVerify) {
    const saved = reg.targets[target] || {};
    if (target === 'codex') {
      results.codex = verifyCodexTarget({
        codexHome: opts.codexHome ?? saved.codexHome ?? undefined,
        profileName: opts.profileName ?? saved.profileName ?? undefined,
        runLiveCli: opts.runLiveCli ?? true,
      });
    } else {
      results.agy = verifyAgyTarget({
        agyConfigDir: opts.agyConfigDir ?? saved.agyConfigDir ?? undefined,
        pluginName: opts.pluginName ?? saved.pluginName ?? undefined,
        runLiveCli: opts.runLiveCli ?? true,
      });
    }
  }

  const ok = toVerify.length > 0 && toVerify.every((t) => results[t]?.ok === true);
  return {
    ok,
    targets: results,
  };
}
