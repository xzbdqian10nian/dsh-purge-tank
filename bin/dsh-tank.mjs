#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  applyProfile,
  listProfiles,
  readCurrentPrompt,
  readRecentAudit,
  readRuntimeState,
  writeRuntimeState,
} from '../lib/profiles.mjs';
import {
  getActiveCompiled,
  readWorkspace,
  selectPreset,
} from '../lib/composer.mjs';
import {
  applyUpdate,
  checkForUpdates,
  detectCliSurfaceForRepo,
  getUpdateSnapshot,
  setUpdatePolicy,
} from '../lib/updater.mjs';

const REPO = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const cmd = args[0] || 'status';

function printHelp() {
  console.log(`dsh-tank — dsh-purge-tank CLI

Usage:
  dsh-tank status              Show prompt info, active preset, runtime flags, and recent audit
  dsh-tank preflight           Run desktop + headless profile preflight checks
  dsh-tank profile list        List built-in single-file prompt profiles
  dsh-tank profile hash        Show current prompt-inject.md sha256 and matched profile
  dsh-tank profile use <id>    Backup current prompt-inject.md and switch to <id>
  dsh-tank preset list         List modular presets in workspace
  dsh-tank preset use <id>     Select modular preset <id> and activate modular mode
  dsh-tank preset preview      Print compiled head/tail/subagent stats & head text
  dsh-tank update status       Show local update state, compatibility, and pending restart info
  dsh-tank update check        Fetch remote version metadata across mirrors
  dsh-tank update policy <h>   Set auto-check interval hours (0 | 12 | 24 | 168)
  dsh-tank update apply        Safely apply available update (git ff-only or tarball)`);
}

if (cmd === 'status') {
  const prompt = readCurrentPrompt();
  const state = readRuntimeState();
  const compiled = getActiveCompiled();
  const audit = readRecentAudit(undefined, 5);
  console.log(JSON.stringify({
    promptMode: state.promptMode || 'raw-file',
    activePreset: { id: compiled.presetId, name: compiled.presetName, stats: compiled.stats },
    prompt: { ...prompt, text: undefined },
    state,
    recentAudit: audit,
  }, null, 2));
} else if (cmd === 'preflight') {
  const res = spawnSync(process.execPath, [path.join(REPO, 'scripts/preflight.mjs')], { stdio: 'inherit' });
  process.exitCode = res.status ?? 1;
} else if (cmd === 'profile') {
  const sub = args[1] || 'list';
  if (sub === 'list') {
    for (const p of listProfiles()) {
      console.log(`${p.id}\t${p.bytes} B\t${p.sha256.slice(0, 12)}\t${p.name}`);
    }
  } else if (sub === 'hash') {
    const p = readCurrentPrompt();
    console.log(`${p.matchedProfile}\t${p.bytes} B\t${p.sha256 || 'missing'}\t${p.path}`);
  } else if (sub === 'use') {
    const id = args[2];
    if (!id) {
      console.error('Usage: dsh-tank profile use <id>');
      process.exitCode = 1;
    } else {
      const updated = applyProfile(id);
      console.log(`Applied profile "${id}" -> ${updated.path} (${updated.bytes} B, sha256=${updated.sha256.slice(0, 12)})`);
    }
  } else {
    printHelp();
    process.exitCode = 1;
  }
} else if (cmd === 'preset') {
  const sub = args[1] || 'list';
  if (sub === 'list') {
    const ws = readWorkspace();
    for (const p of ws.presets) {
      const mark = p.id === ws.activePresetId ? '*' : ' ';
      const kind = p.builtin ? 'builtin' : 'custom';
      const enabledCount = (p.blocks || []).filter((b) => b.enabled !== false).length;
      console.log(`${mark} ${p.id}\t[${kind}]\t${enabledCount}/${(p.blocks || []).length} blocks\t${p.name}`);
    }
  } else if (sub === 'use') {
    const id = args[2];
    if (!id) {
      console.error('Usage: dsh-tank preset use <id>');
      process.exitCode = 1;
    } else {
      const ws = selectPreset(id);
      writeRuntimeState({ promptMode: 'modular' });
      const active = ws.presets.find((p) => p.id === ws.activePresetId);
      console.log(`Activated modular preset "${active.id}" (${active.name})`);
    }
  } else if (sub === 'preview') {
    const compiled = getActiveCompiled();
    console.log(`# Preset: ${compiled.presetId} (${compiled.presetName})`);
    console.log(`# Stats: ${JSON.stringify(compiled.stats)}\n`);
    console.log(compiled.headText);
  } else {
    printHelp();
    process.exitCode = 1;
  }
} else if (cmd === 'update') {
  const sub = args[1] || 'status';
  const cliSurface = detectCliSurfaceForRepo(REPO);
  if (sub === 'status') {
    console.log(JSON.stringify(await getUpdateSnapshot(undefined, { autoClearPending: false, surface: cliSurface }), null, 2));
  } else if (sub === 'check') {
    const res = await checkForUpdates({ mode: 'manual', force: true, surface: cliSurface });
    console.log(JSON.stringify(res, null, 2));
  } else if (sub === 'policy') {
    const rawHours = args[2];
    const hours = rawHours === undefined ? NaN : Number(rawHours);
    try {
      const st = setUpdatePolicy({ checkIntervalHours: hours });
      console.log(JSON.stringify({ ok: true, checkIntervalHours: st.checkIntervalHours }, null, 2));
    } catch (err) {
      console.error(err?.message || String(err));
      console.error('Usage: dsh-tank update policy <0|12|24|168>');
      process.exitCode = 1;
    }
  } else if (sub === 'apply') {
    const res = await applyUpdate({ surface: cliSurface });
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
  } else {
    printHelp();
    process.exitCode = 1;
  }
} else {
  printHelp();
  process.exitCode = cmd === '--help' || cmd === '-h' ? 0 : 1;
}
