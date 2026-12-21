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
import {
  getTargetsStatus,
  installTargets,
  setTargetsEnabled,
  syncTargets,
  uninstallTargets,
  verifyTargets,
} from '../lib/targets/index.mjs';

const REPO = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const cmd = args[0] || 'status';

const VALUE_FLAGS = new Map([
  ['--preset', 'presetId'],
  ['--mode', 'mode'],
  ['--profile', 'profileName'],
  ['--plugin', 'pluginName'],
  ['--tail', 'tailMode'],
  ['--codex-home', 'codexHome'],
  ['--agy-config', 'agyConfigDir'],
]);

function parseCliFlags(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      const name = eqIdx === -1 ? token : token.slice(0, eqIdx);

      if (VALUE_FLAGS.has(name)) {
        const key = VALUE_FLAGS.get(name);
        let val;
        if (eqIdx !== -1) {
          val = token.slice(eqIdx + 1);
          if (!val) {
            throw new Error(`Option ${name} requires a non-empty value`);
          }
        } else {
          if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
            throw new Error(`Option ${name} requires a value`);
          }
          i += 1;
          val = argv[i];
        }
        flags[key] = val;
        continue;
      }

      if (eqIdx !== -1) {
        throw new Error(`Unknown option: ${token}`);
      }

      if (name === '--no-hooks') {
        flags.installHooks = false;
      } else if (name === '--disabled') {
        flags.enabled = false;
      } else if (name === '--dry-run') {
        flags.dryRun = true;
      } else if (name === '--sync') {
        flags.sync = true;
      } else if (name === '--no-live') {
        flags.runLiveCli = false;
      } else if (name === '--json') {
        flags.json = true;
      } else {
        throw new Error(`Unknown option: ${name}`);
      }
      continue;
    }

    if (token.startsWith('-') && token !== '-') {
      throw new Error(`Unknown option: ${token}`);
    }

    positionals.push(token);
  }

  return { positionals, flags };
}

function buildTargetOpts(flags) {
  return {
    presetId: flags.presetId,
    mode: flags.mode,
    profileName: flags.profileName,
    pluginName: flags.pluginName,
    tailMode: flags.tailMode,
    installHooks: flags.installHooks,
    enabled: flags.enabled,
    dryRun: flags.dryRun,
    runLiveCli: flags.runLiveCli,
    codexHome: flags.codexHome,
    agyConfigDir: flags.agyConfigDir,
  };
}

function printWarnings(res) {
  const results = res?.results || res?.targets || {};
  for (const [name, entry] of Object.entries(results)) {
    for (const w of entry?.warnings || []) {
      console.warn(`[${name}] warning: ${w}`);
    }
  }
}

function printHelp() {
  console.log(`dsh-tank — dsh-purge-tank CLI

Usage:
  dsh-tank status                         Show prompt info, active preset, runtime flags, and recent audit
  dsh-tank preflight                      Run desktop + headless profile preflight checks
  dsh-tank profile list                   List built-in single-file prompt profiles
  dsh-tank profile hash                   Show current prompt-inject.md sha256 and matched profile
  dsh-tank profile use <id>               Backup current prompt-inject.md and switch to <id>
  dsh-tank preset list                    List modular presets in workspace
  dsh-tank preset use <id> [--sync]       Select modular preset <id> and optionally sync installed targets
  dsh-tank preset preview                 Print compiled head/tail/subagent stats & head text
  dsh-tank target status [codex|agy|all]  Show registry and live status for Codex / Antigravity targets
  dsh-tank target install <codex|agy|all> Install prompt + hooks into Codex and/or Antigravity
  dsh-tank target sync [codex|agy|all]    Sync installed target(s) to current or --preset <id>
  dsh-tank target enable <codex|agy|all>  Enable target injection and sync immediately
  dsh-tank target disable <codex|agy|all> Disable target injection and strip active rules/profile
  dsh-tank target uninstall <codex|agy|all> Remove managed files from target(s)
  dsh-tank target verify [codex|agy|all]  Verify target files, hooks, and live CLI integration
  dsh-tank update status                  Show local update state, compatibility, and pending restart info
  dsh-tank update check                   Fetch remote version metadata across mirrors
  dsh-tank update policy <h>              Set auto-check interval hours (0 | 12 | 24 | 168)
  dsh-tank update apply                   Safely apply available update (git ff-only or tarball)

Target flags:
  --preset <id>       --mode <profile|agents|both|replace|hooks-only>
  --profile <name>    --plugin <name>     --tail <per-turn|session-start|off>
  --codex-home <dir>  --agy-config <dir>  --no-hooks  --disabled
  --dry-run           --no-live           --json`);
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
    try {
      const { positionals, flags } = parseCliFlags(args.slice(2));
      const id = positionals[0];
      if (!id || positionals.length > 1) {
        console.error('Usage: dsh-tank preset use <id> [--sync]');
        process.exitCode = 1;
      } else {
        const ws = selectPreset(id);
        writeRuntimeState({ promptMode: 'modular' });
        const active = ws.presets.find((p) => p.id === ws.activePresetId);
        console.log(`Activated modular preset "${active.id}" (${active.name})`);
        if (flags.sync) {
          const syncRes = syncTargets('all', {
            presetId: active.id,
            codexHome: flags.codexHome,
            agyConfigDir: flags.agyConfigDir,
            dryRun: flags.dryRun,
          });
          if (syncRes.skipped) {
            console.log('No installed external targets to sync.');
          } else {
            const names = Object.keys(syncRes.results);
            console.log(`Synced targets [${names.join(', ')}] to preset "${active.id}"${flags.dryRun ? ' (dry-run)' : ''}`);
            printWarnings(syncRes);
          }
        }
      }
    } catch (err) {
      console.error(err?.message || String(err));
      process.exitCode = 1;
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
} else if (cmd === 'target') {
  const sub = args[1] || 'status';
  try {
    const { positionals, flags } = parseCliFlags(args.slice(2));
    const targetOpts = buildTargetOpts(flags);

    if (sub === 'status') {
      if (positionals.length > 1) {
        console.error('Usage: dsh-tank target status [codex|agy|all]');
        process.exitCode = 1;
      } else {
        const res = getTargetsStatus(positionals[0] || 'all', targetOpts);
        console.log(JSON.stringify(res, null, 2));
      }
    } else if (sub === 'install') {
      if (positionals.length !== 1) {
        console.error('Usage: dsh-tank target install <codex|agy|all> [options]');
        process.exitCode = 1;
      } else {
        const res = installTargets(positionals[0], targetOpts);
        if (flags.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          const names = Object.keys(res.results);
          console.log(`Installed target(s) [${names.join(', ')}] with preset "${res.presetId}"${res.dryRun ? ' (dry-run)' : ''}`);
          printWarnings(res);
        }
      }
    } else if (sub === 'sync') {
      if (positionals.length > 1) {
        console.error('Usage: dsh-tank target sync [codex|agy|all] [options]');
        process.exitCode = 1;
      } else {
        const res = syncTargets(positionals[0] || 'all', targetOpts);
        if (flags.json) {
          console.log(JSON.stringify(res, null, 2));
        } else if (res.skipped) {
          console.log(res.reason || 'No installed targets');
        } else {
          const names = Object.keys(res.results);
          console.log(`Synced target(s) [${names.join(', ')}]${res.dryRun ? ' (dry-run)' : ''}`);
          printWarnings(res);
        }
      }
    } else if (sub === 'enable' || sub === 'disable') {
      if (positionals.length !== 1) {
        console.error(`Usage: dsh-tank target ${sub} <codex|agy|all>`);
        process.exitCode = 1;
      } else {
        const enabled = sub === 'enable';
        const res = setTargetsEnabled(positionals[0], enabled, targetOpts);
        if (flags.json) {
          console.log(JSON.stringify(res, null, 2));
        } else if (res.skipped) {
          console.log(res.reason || 'No installed targets');
        } else {
          const names = Object.keys(res.results);
          console.log(`${enabled ? 'Enabled' : 'Disabled'} target(s) [${names.join(', ')}]${res.dryRun ? ' (dry-run)' : ''}`);
          printWarnings(res);
        }
      }
    } else if (sub === 'uninstall') {
      if (positionals.length !== 1) {
        console.error('Usage: dsh-tank target uninstall <codex|agy|all> [--dry-run]');
        process.exitCode = 1;
      } else {
        const res = uninstallTargets(positionals[0], targetOpts);
        if (flags.json) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          const names = Object.keys(res.results);
          console.log(`Uninstalled target(s) [${names.join(', ')}]${res.dryRun ? ' (dry-run)' : ''}`);
          printWarnings(res);
        }
      }
    } else if (sub === 'verify') {
      if (positionals.length > 1) {
        console.error('Usage: dsh-tank target verify [codex|agy|all] [--no-live]');
        process.exitCode = 1;
      } else {
        const res = verifyTargets(positionals[0] || 'all', targetOpts);
        console.log(JSON.stringify(res, null, 2));
        if (!res.ok) {
          process.exitCode = 1;
        }
      }
    } else {
      printHelp();
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(err?.message || String(err));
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
