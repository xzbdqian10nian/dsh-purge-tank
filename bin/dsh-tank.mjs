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
} from '../lib/profiles.mjs';

const REPO = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const cmd = args[0] || 'status';

function printHelp() {
  console.log(`dsh-tank — dsh-purge-tank CLI

Usage:
  dsh-tank status              Show prompt info, runtime flags, and recent audit entries
  dsh-tank preflight           Run desktop + headless profile preflight checks
  dsh-tank profile list        List built-in prompt profiles
  dsh-tank profile hash        Show current prompt-inject.md sha256 and matched profile
  dsh-tank profile use <id>    Backup current prompt-inject.md and switch to <id>`);
}

if (cmd === 'status') {
  const prompt = readCurrentPrompt();
  const state = readRuntimeState();
  const audit = readRecentAudit(undefined, 5);
  console.log(JSON.stringify({ prompt: { ...prompt, text: undefined }, state, recentAudit: audit }, null, 2));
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
} else {
  printHelp();
  process.exitCode = cmd === '--help' || cmd === '-h' ? 0 : 1;
}
