// Deploy dsh-purge-tank into desktop and/or headless profiles using link: protocol.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { desktopRuntime } from './desktop-runtime.mjs';
import { NAME, REPO, verifyPackage } from './verify-package.mjs';

const FILES = ['package.json', 'pnpm-lock.yaml', 'node_modules'];
const basename = 'cordis.patch.yml';
const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = (file) => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;

function run(command, args, cwd) {
  return execFileSync(command, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 90_000,
    env: { ...process.env, CI: 'true', COPYFILE_DISABLE: '1' },
    encoding: 'utf8',
    // Windows 下 .cmd/.bat 包装器（pnpm/node）必须由 shell 解析。
    shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(command),
  });
}

function ensureStopped(runtime) {
  if (process.platform === 'win32') {
    const image = path.basename(runtime.executable || 'DeepSeek Harness.exe');
    const res = spawnSync('tasklist', ['/FI', `IMAGENAME eq ${image}`, '/NH'], { encoding: 'utf8', timeout: 10_000 });
    const out = String(res.stdout || '');
    if (res.status === 0 && out.toLowerCase().includes(image.toLowerCase())) {
      throw Error('Quit all DeepSeek Harness Desktop windows and processes before deploying.');
    }
    return;
  }
  const pattern = '^' + runtime.executable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($| )';
  const status = spawnSync('/usr/bin/pgrep', ['-f', pattern]).status;
  if (status !== 1) throw Error('Quit all DeepSeek Harness Desktop windows and processes before deploying.');
}

function parseArgs(argv) {
  let surface = 'desktop';
  let yes = false;
  let uninstall = false;
  let useCopy = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--yes') yes = true;
    else if (a === '--uninstall') uninstall = true;
    else if (a === '--link') useCopy = false;
    else if (a === '--copy') useCopy = true;
    else if (a === '--surface') surface = argv[++i] || '';
    else if (a.startsWith('--surface=')) surface = a.slice('--surface='.length);
    else throw Error(`Unknown argument: ${a}`);
  }
  if (!['desktop', 'headless', 'all'].includes(surface)) {
    throw Error('Usage: node scripts/install.mjs [--surface desktop|headless|all] [--link|--copy] [--uninstall] [--yes]');
  }
  return { surface, yes, uninstall, useCopy };
}

function deploy(stage, dir, backup) {
  const moved = [];
  const installed = [];
  try {
    for (const file of FILES) {
      const target = path.join(dir, file);
      if (exists(target)) {
        fs.renameSync(target, path.join(backup, file));
        moved.push(file);
      }
      const staged = path.join(stage, file);
      if (exists(staged)) {
        fs.renameSync(staged, target);
        installed.push(file);
      }
    }
  } catch (error) {
    try {
      for (const file of installed.reverse()) fs.renameSync(path.join(dir, file), path.join(stage, file));
      for (const file of moved.reverse()) fs.renameSync(path.join(backup, file), path.join(dir, file));
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], `Rollback incomplete. Backup: ${backup}`);
    }
    throw error;
  }
}

async function deploySurface({ surface, home, runtime, release, uninstall, useCopy, yes }) {
  const dir = path.join(home, 'profiles', surface);
  const manifest = path.join(dir, 'package.json');
  const patch = path.join(dir, basename);
  const before = fs.readFileSync(manifest, 'utf8');
  const beforePatch = fs.readFileSync(patch, 'utf8');
  const pkg = JSON.parse(before);
  const bundles = pkg.dsh?.profile?.bundles;
  const requiredBundle = surface === 'desktop' ? '@deepseek-ai/dsh-web-app' : '@deepseek-ai/dsh-headless';
  if (!Array.isArray(bundles) || !bundles.includes(requiredBundle)) {
    throw Error(`Profile ${surface} is missing ${requiredBundle}`);
  }
  const patchText = beforePatch.replace(/^\s*#.*$/gm, '');
  if (bundles.includes('dsh-purge') || pkg.dependencies?.['dsh-purge'] ||
      /\bdsh-purge\b(?!-tank\b)/.test(patchText)) {
    throw Error(`Legacy dsh-purge registration detected in ${dir}. Back up and remove it first.`);
  }
  if (uninstall && /\bdsh-purge-tank\b/.test(patchText)) {
    throw Error(`Remove the dsh-purge-tank override from ${patch} before uninstalling.`);
  }

  console.log(`${uninstall ? 'Uninstall' : 'Install'} ${NAME}${release ? '@' + release.version : ''} (${useCopy ? 'file:' : 'link:'}) -> ${dir}`);
  if (!yes) {
    console.log('Dry run: add --yes to apply changes.');
    return;
  }
  if (surface === 'desktop') ensureStopped(runtime);

  const lock = path.join(path.dirname(dir), `.dsh-purge-tank-install-lock-${surface}`);
  fs.mkdirSync(lock, { mode: 0o700 });
  let stage;
  try {
    stage = fs.mkdtempSync(path.join(path.dirname(dir), '.dsh-tank-stage-'));
    const state = path.join(home, 'dsh-purge-tank-maintenance');
    fs.mkdirSync(state, { recursive: true, mode: 0o700 });
    const next = bundles.filter((bundle) => bundle !== NAME);
    const deps = (pkg.dependencies ??= {});
    if (uninstall) {
      delete deps[NAME];
    } else {
      deps[NAME] = `${useCopy ? 'file' : 'link'}:${path.resolve(REPO)}`;
      next.push(NAME);
    }
    pkg.dsh.profile.bundles = next;
    fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(pkg, null, 2) + '\n', {
      mode: fs.statSync(manifest).mode & 0o777,
    });
    for (const file of ['pnpm-workspace.yaml', '.npmrc']) {
      const candidate = path.join(dir, file);
      if (exists(candidate)) fs.copyFileSync(candidate, path.join(stage, file));
    }
    run(runtime.node, [runtime.pnpm, 'install', '--offline', '--ignore-scripts', '--no-frozen-lockfile'], stage);
    if (!uninstall) {
      const installed = path.join(stage, 'node_modules', NAME);
      if (!useCopy && fs.realpathSync(installed) !== fs.realpathSync(REPO)) {
        throw Error('Staged link installation does not resolve to the repository');
      }
      const verified = await verifyPackage(installed, { allowRootSymlink: !useCopy });
      if (verified.version !== release.version || readJSON(path.join(stage, 'package.json')).dependencies[NAME] !== deps[NAME]) {
        throw Error('Staged installation does not match the requested release');
      }
    }
    if (surface === 'desktop') ensureStopped(runtime);
    if (fs.readFileSync(manifest, 'utf8') !== before || fs.readFileSync(patch, 'utf8') !== beforePatch) {
      throw Error('Profile changed while installing; nothing was deployed');
    }
    const backup = fs.mkdtempSync(path.join(state, `${surface}-before-`));
    fs.copyFileSync(patch, path.join(backup, basename));
    deploy(stage, dir, backup);
    console.log(`Backup: ${backup}`);
  } finally {
    if (stage) fs.rmSync(stage, { recursive: true, force: true });
    fs.rmdirSync(lock);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const home = path.resolve(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'));
  const runtime = desktopRuntime();
  const release = opts.uninstall ? null : await verifyPackage();
  const surfaces = opts.surface === 'all' ? ['desktop', 'headless'] : [opts.surface];
  for (const surface of surfaces) {
    await deploySurface({ ...opts, surface, home, runtime, release });
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  if (error.stderr) console.error(error.stderr);
  process.exitCode = 1;
}
