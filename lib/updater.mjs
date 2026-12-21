import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { logAudit } from './audit.mjs';
import {
  assertSafeRelativeEntry,
  parseSemver,
  verifyPackageEntryImport,
  verifyPackageManifestAndAssets,
} from './package-contract.mjs';
import { getDshHome, getStateDir } from './profiles.mjs';
import {
  DEFAULT_SHARED_STATE_ROOT,
  atomicWrite,
  canonicalizePathDeep,
  fsyncDirBestEffort,
  isOsLockHeld,
  tryAcquireOsLock,
} from './shared-lock.mjs';

export { DEFAULT_SHARED_STATE_ROOT, parseSemver };

const execFileAsync = promisify(execFile);

export const REPO_SLUG = 'xzbdqian10nian/dsh-purge-tank';
export const DEFAULT_BRANCH = 'main';
export const REPO_ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const SUPPORTED_DSH_CLI_TARGET = '0.2.1-rc.3';
export const SUPPORTED_DSH_MIN = '0.2.1-rc.3';
export const SUPPORTED_DSH_MAX_EXCLUSIVE = '0.4.0';

/** Whether a host version is within the declared compatibility window. */
export function isSupportedDshVersion(version) {
  const cmpMin = compareSemver(version, SUPPORTED_DSH_MIN);
  const cmpMax = compareSemver(version, SUPPORTED_DSH_MAX_EXCLUSIVE);
  return cmpMin !== null && cmpMax !== null && cmpMin >= 0 && cmpMax < 0;
}
export const VALID_INTERVAL_HOURS = new Set([0, 12, 24, 168]);
export const DEFAULT_INTERVAL_HOURS = 24;
export const ALLOWED_HOSTS = new Set([
  'github.com',
  'codeload.github.com',
  'api.github.com',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'cdn.jsdelivr.net',
]);
export const TARBALL_COPY_ITEMS = [
  'lib',
  'client.js',
  'locale',
  'icon.svg',
  'prompts',
  'bin',
  'scripts',
  'cordis.patch.yml',
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'NOTICE',
  'LICENSE',
];

const DEFAULT_INFO_PLIST_PATH = '/Applications/DeepSeek Harness.app/Contents/Info.plist';
const MAX_TARBALL_BYTES = 20 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 50 * 1024 * 1024;
const MAX_TAR_ENTRIES = 2000;
const MAX_TAR_HEADERS = 2500;
const MAX_PAX_BYTES = 64 * 1024;
const GIT_INSPECT_CACHE_MS = 5000;
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SHA1_HEX_RE = /^[0-9a-f]{40}$/i;

const inspectCache = new Map();
const activeCheckPromises = new Map();
const updateOps = new Map();
let checkInFlight = false;
let updateInFlight = false;
let activeOpId = '';
let lastOpSummary = null;

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function assertValidRepoSlug(repoSlug) {
  const s = String(repoSlug || '').trim();
  if (!REPO_SLUG_RE.test(s) || s.includes('..')) {
    const err = new Error(`Invalid repository slug: ${repoSlug}`);
    err.code = 'INVALID_REPO_SLUG';
    throw err;
  }
  return s;
}

function defaultReleaseUrl(repoSlug = REPO_SLUG, branch = DEFAULT_BRANCH) {
  return `https://github.com/${repoSlug}/blob/${branch}/CHANGELOG.md`;
}

export function getUpdateStatePath(home) {
  return path.join(getStateDir(home), 'update-state.json');
}

export function readUpdateState(home) {
  const defaults = {
    checkIntervalHours: DEFAULT_INTERVAL_HOURS,
    lastCheckedAt: '',
    lastAttemptAt: '',
    lastStatus: 'idle',
    lastError: '',
    latestVersion: '',
    latestDshTarget: '',
    latestDshCliTarget: '',
    latestSource: '',
    commitSha: '',
    releaseNotes: '',
    releaseUrl: defaultReleaseUrl(),
    ignoredVersion: '',
    pendingRestartVersion: '',
    updatedAt: '',
  };
  try {
    const raw = fs.readFileSync(getUpdateStatePath(home), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    const interval = Number(parsed.checkIntervalHours);
    return {
      checkIntervalHours: VALID_INTERVAL_HOURS.has(interval) ? interval : DEFAULT_INTERVAL_HOURS,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : '',
      lastAttemptAt: typeof parsed.lastAttemptAt === 'string' ? parsed.lastAttemptAt : '',
      lastStatus: parsed.lastStatus === 'ok' || parsed.lastStatus === 'error' ? parsed.lastStatus : 'idle',
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : '',
      latestVersion: typeof parsed.latestVersion === 'string' ? parsed.latestVersion : '',
      latestDshTarget: typeof parsed.latestDshTarget === 'string' ? parsed.latestDshTarget : '',
      latestDshCliTarget: typeof parsed.latestDshCliTarget === 'string' ? parsed.latestDshCliTarget : '',
      latestSource: typeof parsed.latestSource === 'string' ? parsed.latestSource : '',
      commitSha: typeof parsed.commitSha === 'string' ? parsed.commitSha : '',
      releaseNotes: typeof parsed.releaseNotes === 'string' ? parsed.releaseNotes : '',
      releaseUrl: typeof parsed.releaseUrl === 'string' && parsed.releaseUrl ? parsed.releaseUrl : defaults.releaseUrl,
      ignoredVersion: typeof parsed.ignoredVersion === 'string' ? parsed.ignoredVersion : '',
      pendingRestartVersion: typeof parsed.pendingRestartVersion === 'string' ? parsed.pendingRestartVersion : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return defaults;
  }
}

export function writeUpdateState(patch = {}, home) {
  const current = readUpdateState(home);
  const next = { ...current };
  if ('checkIntervalHours' in patch) {
    const interval = Number(patch.checkIntervalHours);
    if (VALID_INTERVAL_HOURS.has(interval)) next.checkIntervalHours = interval;
  }
  for (const key of [
    'lastCheckedAt',
    'lastAttemptAt',
    'lastError',
    'latestVersion',
    'latestDshTarget',
    'latestDshCliTarget',
    'latestSource',
    'commitSha',
    'releaseNotes',
    'releaseUrl',
    'ignoredVersion',
    'pendingRestartVersion',
  ]) {
    if (typeof patch[key] === 'string') next[key] = patch[key];
  }
  if (patch.lastStatus === 'idle' || patch.lastStatus === 'ok' || patch.lastStatus === 'error') {
    next.lastStatus = patch.lastStatus;
  }
  next.updatedAt = new Date().toISOString();
  atomicWrite(getUpdateStatePath(home), JSON.stringify(next, null, 2) + '\n', 0o600);
  return next;
}

function comparePreIdentifier(a, b) {
  const aNum = /^\d+$/.test(a);
  const bNum = /^\d+$/.test(b);
  if (aNum && bNum) {
    const diff = Number(a) - Number(b);
    return diff === 0 ? 0 : (diff > 0 ? 1 : -1);
  }
  if (aNum !== bNum) return aNum ? -1 : 1;
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

export function compareSemver(a, b) {
  const pa = typeof a === 'object' && a !== null && 'major' in a ? a : parseSemver(a);
  const pb = typeof b === 'object' && b !== null && 'major' in b ? b : parseSemver(b);
  if (!pa || !pb) return null;

  for (const field of ['major', 'minor', 'patch']) {
    if (pa[field] !== pb[field]) return pa[field] > pb[field] ? 1 : -1;
  }
  const ap = pa.prerelease;
  const bp = pb.prerelease;
  if (ap.length === 0 && bp.length === 0) return 0;
  if (ap.length === 0) return 1;
  if (bp.length === 0) return -1;

  const len = Math.max(ap.length, bp.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= ap.length) return -1;
    if (i >= bp.length) return 1;
    const cmp = comparePreIdentifier(ap[i], bp[i]);
    if (cmp !== 0) return cmp;
  }
  return 0;
}

export function isNewerVersion(remote, local) {
  return compareSemver(remote, local) === 1;
}

function canonicalInstallPath(repoRoot) {
  return canonicalizePathDeep(repoRoot || REPO_ROOT);
}

export function readLocalPackage(repoRoot = REPO_ROOT) {
  try {
    const raw = fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw);
    return {
      name: typeof pkg?.name === 'string' ? pkg.name : '',
      version: typeof pkg?.version === 'string' ? pkg.version : '',
      dshTarget: typeof pkg?.dshTarget === 'string' ? pkg.dshTarget : '',
      dshCliTarget: typeof pkg?.dshCliTarget === 'string' ? pkg.dshCliTarget : '',
    };
  } catch {
    return { name: '', version: '', dshTarget: '', dshCliTarget: '' };
  }
}

function readJsonVersion(file, extract) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const v = extract(data);
    return typeof v === 'string' && v.trim() ? v.trim() : '';
  } catch {
    return '';
  }
}

/**
 * 读取已安装桌面端版本：macOS 走 Info.plist；Windows / Linux 读取 Electron resources
 * 下的 runtime/desktop-runtime.json、runtime/runtime.json 或 app.asar.unpacked 包版本。
 * 找不到时返回 ''（调用方按 unknown 处理，不误判为不兼容）。
 */
export function detectInstalledDshVersion(plistPath = DEFAULT_INFO_PLIST_PATH, opts = {}) {
  if (plistPath) {
    try {
      const plist = fs.readFileSync(plistPath, 'utf8');
      const match = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
      if (match?.[1]?.trim()) return match[1].trim();
    } catch { /* fall through to desktop app discovery */ }
  }
  const appPath = opts.appPath || process.env.DSH_DESKTOP_APP;
  const platform = opts.platform || process.platform;
  const candidates = [];
  if (appPath) candidates.push(path.resolve(appPath));
  if (platform === 'darwin') {
    candidates.push('/Applications/DeepSeek Harness.app');
  } else if (platform === 'win32') {
    const local = process.env.LOCALAPPDATA || '';
    const pf = process.env.ProgramFiles || '';
    if (local) candidates.push(path.join(local, 'Programs', 'DeepSeek Harness'), path.join(local, 'Programs', 'deepseek-harness'));
    if (pf) candidates.push(path.join(pf, 'DeepSeek Harness'), path.join(pf, 'deepseek-harness'));
  } else {
    candidates.push('/opt/DeepSeek Harness', '/opt/deepseek-harness');
  }
  for (const root of candidates) {
    const resDirs = platform === 'darwin' && root.toLowerCase().endsWith('.app')
      ? [path.join(root, 'Contents', 'Resources')]
      : [path.join(root, 'resources'), path.join(root, 'Resources'), root];
    for (const res of resDirs) {
      for (const candidate of [
        path.join(res, 'runtime', 'desktop-runtime.json'),
        path.join(res, 'runtime', 'runtime.json'),
        path.join(res, 'desktop-runtime.json'),
      ]) {
        const version = readJsonVersion(candidate, (d) => d?.release?.version || d?.desktopVersion || d?.version);
        if (version) return version;
      }
      const pkgVersion = readJsonVersion(path.join(res, 'app.asar.unpacked', 'dsh', 'package.json'), (d) => d?.version);
      if (pkgVersion) return pkgVersion;
    }
  }
  return '';
}

export function detectLinkedSurfaces(home, repoRoot) {
  if (!home && !repoRoot) return [];
  const dshHome = getDshHome(home);
  const canonRepo = canonicalInstallPath(repoRoot || REPO_ROOT);
  const linked = [];
  for (const [profileName, surface] of [['desktop', 'desktop'], ['headless', 'cli']]) {
    const modPath = path.join(dshHome, 'profiles', profileName, 'node_modules', 'dsh-purge-tank');
    try {
      if (fs.existsSync(modPath) && fs.realpathSync(modPath) === canonRepo) {
        linked.push(surface);
      }
    } catch { /* ignore */ }
  }
  return linked;
}

export function detectCliSurfaceForRepo(repoRoot = REPO_ROOT, home) {
  const linked = detectLinkedSurfaces(home, repoRoot);
  if (linked.length === 2) return 'both';
  if (linked.length === 1) return linked[0];
  return 'cli';
}

export function detectHostTargets({
  home,
  repoRoot,
  infoPlistPath,
  appPath,
  platform = process.platform,
  cliPkgPath,
  cliBinPath,
  installedDshVersion,
  surface = 'auto',
} = {}) {
  if (installedDshVersion !== undefined) {
    const v = String(installedDshVersion || '').trim();
    return {
      desktopVersion: v,
      cliVersion: '',
      surface: v ? 'desktop' : 'unknown',
      linkedSurfaces: v ? ['desktop'] : [],
      detectedVersion: v,
    };
  }

  // Tests may pin a missing plist explicitly; only default lookup falls back to cross-platform discovery.
  const desktopVersion = infoPlistPath !== undefined && !infoPlistPath && !appPath
    ? ''
    : detectInstalledDshVersion(infoPlistPath || (platform === 'darwin' ? DEFAULT_INFO_PLIST_PATH : ''), { platform, appPath });
  let cliVersion = '';

  const cliCandidates = [];
  if (cliPkgPath !== undefined) {
    if (cliPkgPath) cliCandidates.push(cliPkgPath);
  } else {
    const binTarget = cliBinPath !== undefined
      ? cliBinPath
      : (process.env.DSH_CLI_BIN || (process.platform === 'win32'
          ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'npm', 'dsh.cmd')
          : path.join(os.homedir(), '.local/bin/dsh')));
    if (binTarget) {
      const absBin = path.resolve(binTarget);
      let realBin = absBin;
      try {
        realBin = fs.realpathSync(absBin);
      } catch { /* keep unresolved */ }
      const realDir = path.dirname(realBin);
      const absDir = path.dirname(absBin);
      cliCandidates.push(
        path.join(realDir, 'package.json'),
        path.resolve(realDir, '../package.json'),
        path.resolve(realDir, '../../package.json'),
        path.resolve(realDir, '../../../package.json'),
        path.resolve(absDir, '../package.json'),
        path.resolve(absDir, '../lib/node_modules/@deepseek-ai/dsh/package.json'),
      );
    }
    const homeDir = os.homedir();
    if (homeDir) {
      cliCandidates.push(path.join(homeDir, '.local/lib/node_modules/@deepseek-ai/dsh/package.json'));
      if (process.platform === 'win32') {
        const appData = process.env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
        cliCandidates.push(
          path.join(appData, 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
          path.join(homeDir, '.dsh', 'cli', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
        );
      }
      // npm 全局前缀可通过环境变量覆盖（Windows 常见）。
      const prefix = process.env.NPM_CONFIG_PREFIX || process.env.npm_config_prefix;
      if (prefix) {
        cliCandidates.push(
          path.join(prefix, 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
          path.join(prefix, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
        );
      }
    }
    if (process.env.HOME && process.env.HOME !== homeDir) {
      cliCandidates.push(path.join(process.env.HOME, '.local/lib/node_modules/@deepseek-ai/dsh/package.json'));
    }
  }

  for (const candidate of new Set(cliCandidates)) {
    try {
      const raw = fs.readFileSync(candidate, 'utf8');
      const pkg = JSON.parse(raw);
      if (pkg?.name === '@deepseek-ai/dsh' && typeof pkg?.version === 'string' && parseSemver(pkg.version)) {
        cliVersion = pkg.version.trim();
        break;
      }
    } catch { /* try next */ }
  }

  const formatDualDetected = () => [
    desktopVersion ? `desktop:${desktopVersion}` : '',
    cliVersion ? `cli:${cliVersion}` : '',
  ].filter(Boolean).join(', ');

  const linkedSurfaces = detectLinkedSurfaces(home, repoRoot);

  if (linkedSurfaces.length > 0) {
    if (linkedSurfaces.length === 2) {
      return {
        desktopVersion,
        cliVersion,
        surface: 'both',
        linkedSurfaces,
        detectedVersion: formatDualDetected(),
      };
    }
    const only = linkedSurfaces[0];
    const ver = only === 'desktop' ? desktopVersion : cliVersion;
    return {
      desktopVersion,
      cliVersion,
      surface: ver ? only : 'unknown',
      linkedSurfaces,
      detectedVersion: ver,
    };
  }

  if (surface === 'desktop') {
    return {
      desktopVersion,
      cliVersion,
      surface: desktopVersion ? 'desktop' : 'unknown',
      linkedSurfaces: ['desktop'],
      detectedVersion: desktopVersion,
    };
  }
  if (surface === 'cli') {
    return {
      desktopVersion,
      cliVersion,
      surface: cliVersion ? 'cli' : 'unknown',
      linkedSurfaces: ['cli'],
      detectedVersion: cliVersion,
    };
  }
  if (surface === 'both') {
    return {
      desktopVersion,
      cliVersion,
      surface: 'both',
      linkedSurfaces: ['desktop', 'cli'],
      detectedVersion: formatDualDetected(),
    };
  }

  if (desktopVersion) {
    return {
      desktopVersion,
      cliVersion,
      surface: 'desktop',
      linkedSurfaces: ['desktop'],
      detectedVersion: desktopVersion,
    };
  }
  if (cliVersion) {
    return {
      desktopVersion: '',
      cliVersion,
      surface: 'cli',
      linkedSurfaces: ['cli'],
      detectedVersion: cliVersion,
    };
  }
  return {
    desktopVersion: '',
    cliVersion: '',
    surface: 'unknown',
    linkedSurfaces: [],
    detectedVersion: '',
  };
}

export function evaluateCompatibility(latestTargetOrPkg, hostOrVersion, _localDshTarget = '') {
  const host = typeof hostOrVersion === 'string'
    ? {
        desktopVersion: hostOrVersion.trim(),
        cliVersion: '',
        surface: hostOrVersion.trim() ? 'desktop' : 'unknown',
        linkedSurfaces: hostOrVersion.trim() ? ['desktop'] : [],
        detectedVersion: hostOrVersion.trim(),
      }
    : (hostOrVersion || { desktopVersion: '', cliVersion: '', surface: 'unknown', linkedSurfaces: [], detectedVersion: '' });

  const remoteDshTarget = typeof latestTargetOrPkg === 'object' && latestTargetOrPkg !== null
    ? String(latestTargetOrPkg.dshTarget || '').trim()
    : String(latestTargetOrPkg || '').trim();
  const rawRemoteCliTarget = typeof latestTargetOrPkg === 'object' && latestTargetOrPkg !== null
    ? String(latestTargetOrPkg.dshCliTarget || '').trim()
    : '';
  const expectedCliTarget = rawRemoteCliTarget || ((remoteDshTarget === '0.2.2-rc.5' || /[<>^~ ]/.test(remoteDshTarget)) ? SUPPORTED_DSH_CLI_TARGET : '');

  let surfaces = [];
  if (Array.isArray(host.linkedSurfaces) && host.linkedSurfaces.length > 0) {
    surfaces = host.linkedSurfaces;
  } else if (host.surface === 'both') {
    surfaces = ['desktop', 'cli'];
  } else if (host.surface === 'desktop' || host.surface === 'cli') {
    surfaces = [host.surface];
  }

  if (surfaces.length === 0) {
    return {
      compatibilityStatus: 'unknown',
      compatible: false,
      compatibilityNote: '无法确认目标宿主兼容性（缺少本地宿主版本或候选版本 dshTarget 声明）。',
    };
  }

  for (const s of surfaces) {
    if (s === 'desktop') {
      const desktopVer = String(host.desktopVersion || '').trim();
      if (!remoteDshTarget || !desktopVer) {
        return {
          compatibilityStatus: 'unknown',
          compatible: false,
          compatibilityNote: '无法确认桌面端目标宿主兼容性（缺少本地 Desktop 版本或候选版本 dshTarget 声明）。',
        };
      }
      if (desktopVer !== remoteDshTarget) {
        // A package may declare a SemVer window (for example ">=0.2.2-rc.5 <0.4.0") when it spans host releases;
        // exact version strings keep the strict match for backward compatibility.
        const withinDeclaredRange = /[<>^~ ]/.test(remoteDshTarget) ? isSupportedDshVersion(desktopVer) : false;
        if (!withinDeclaredRange) {
          return {
            compatibilityStatus: 'incompatible',
            compatible: false,
            compatibilityNote: `新版本桌面端目标宿主为 ${remoteDshTarget}，当前已安装 DeepSeek Harness Desktop 为 ${desktopVer}，可能存在兼容性差异。`,
          };
        }
      }
    } else if (s === 'cli') {
      const cliVer = String(host.cliVersion || '').trim();
      if (!expectedCliTarget || !cliVer) {
        return {
          compatibilityStatus: 'unknown',
          compatible: false,
          compatibilityNote: '无法确认 CLI 目标宿主兼容性（缺少本地 CLI 版本或候选版本 dshCliTarget 声明）。',
        };
      }
      if (cliVer !== expectedCliTarget) {
        return {
          compatibilityStatus: 'incompatible',
          compatible: false,
          compatibilityNote: `新版本 CLI 目标宿主为 ${expectedCliTarget}，当前已安装 DeepSeek Harness CLI 为 ${cliVer}，可能存在兼容性差异。`,
        };
      }
    }
  }

  return {
    compatibilityStatus: 'compatible',
    compatible: true,
    compatibilityNote: '',
  };
}

async function defaultExecGit(args, { cwd, timeout = 3000 } = {}) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout,
    encoding: 'utf8',
  });
  return stdout;
}

function isLocalRemote(originUrl) {
  const raw = String(originUrl || '').trim();
  if (!raw) return false;
  return (
    raw.startsWith('file://')
    || raw.startsWith('/')
    || raw.startsWith('./')
    || raw.startsWith('../')
  );
}

function isTrustedOriginUrl(originUrl, repoSlug = REPO_SLUG, { allowLocalRemote = false } = {}) {
  const raw = String(originUrl || '').trim();
  if (!raw) return false;
  if (isLocalRemote(raw)) return allowLocalRemote === true;

  const escapedSlug = repoSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const httpsRe = new RegExp(`^https://github\\.com/${escapedSlug}(?:\\.git)?/?$`, 'i');
  const scpRe = new RegExp(`^git@github\\.com:${escapedSlug}(?:\\.git)?$`, 'i');
  const sshRe = new RegExp(`^ssh://git@github\\.com/${escapedSlug}(?:\\.git)?/?$`, 'i');
  return httpsRe.test(raw) || scpRe.test(raw) || sshRe.test(raw);
}

export async function inspectInstall(repoRoot = REPO_ROOT, { fresh = false, execGit } = {}) {
  const resolved = path.resolve(repoRoot);
  const now = Date.now();
  if (!fresh && !execGit) {
    const cached = inspectCache.get(resolved);
    if (cached && now - cached.ts < GIT_INSPECT_CACHE_MS) {
      return { ...cached.value };
    }
  }

  let result;
  if (!fs.existsSync(path.join(resolved, '.git'))) {
    result = {
      installMode: 'copy',
      inspectOk: true,
      inspectError: '',
      dirty: false,
      branch: DEFAULT_BRANCH,
      originUrl: '',
    };
  } else {
    const runGit = execGit || defaultExecGit;
    try {
      const statusOut = String(await runGit(['status', '--porcelain'], { cwd: resolved, timeout: 3000 }) || '');
      const branchOut = String(await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: resolved, timeout: 3000 }) || '').trim();
      let originUrl = '';
      try {
        originUrl = String(await runGit(['remote', 'get-url', 'origin'], { cwd: resolved, timeout: 3000 }) || '').trim();
      } catch (remoteErr) {
        const msg = String(remoteErr?.stderr || remoteErr?.message || remoteErr || '');
        if (!/no such remote/i.test(msg)) {
          throw remoteErr;
        }
      }
      result = {
        installMode: 'git',
        inspectOk: true,
        inspectError: '',
        dirty: statusOut.trim().length > 0,
        branch: branchOut,
        originUrl,
      };
    } catch (err) {
      result = {
        installMode: 'git',
        inspectOk: false,
        inspectError: err?.message || String(err),
        dirty: null,
        branch: '',
        originUrl: '',
      };
    }
  }

  if (!execGit && result.inspectOk) {
    inspectCache.set(resolved, { ts: now, value: { ...result } });
  }
  return result;
}

function resolvePendingRestart(state, runningVersion, home, opts = {}) {
  const canClear = opts.canAcknowledgeRestart === true && opts.autoClearPending !== false;
  let pending = state.pendingRestartVersion;
  const cmp = pending && runningVersion ? compareSemver(runningVersion, pending) : null;
  if (canClear && pending && runningVersion && cmp !== null && cmp >= 0) {
    pending = '';
    try {
      if (fs.existsSync(getUpdateStatePath(home))) {
        writeUpdateState({ pendingRestartVersion: '' }, home);
      }
    } catch { /* ignore */ }
  }
  return pending;
}

export function isCheckDue(state, now = Date.now()) {
  if (!state || state.checkIntervalHours === 0) return false;
  if (!state.lastCheckedAt) return true;
  const ts = Date.parse(state.lastCheckedAt);
  if (!Number.isFinite(ts)) return true;
  return now - ts >= state.checkIntervalHours * 3600_000;
}

function buildUpdateCore({ home, opts = {}, localPkg, state, hostTargets }) {
  const installedVersion = localPkg.version || opts.currentVersion || '';
  const runningVersion = opts.runningVersion || opts.currentVersion || installedVersion;
  const pendingRestartVersion = resolvePendingRestart(state, runningVersion, home, opts);
  const pendingMatchesInstalled = Boolean(
    pendingRestartVersion && installedVersion && compareSemver(pendingRestartVersion, installedVersion) === 0,
  );
  const hasUpdate = Boolean(
    state.latestVersion
    && installedVersion
    && isNewerVersion(state.latestVersion, installedVersion)
    && !pendingMatchesInstalled,
  );
  const showBadge = Boolean(
    hasUpdate
    && state.latestVersion
    && state.latestVersion !== state.ignoredVersion
    && !pendingRestartVersion,
  );
  const compat = evaluateCompatibility(
    { dshTarget: state.latestDshTarget, dshCliTarget: state.latestDshCliTarget },
    hostTargets,
    localPkg.dshTarget,
  );
  return {
    installedVersion,
    runningVersion,
    currentVersion: runningVersion,
    pendingRestartVersion,
    pendingMatchesInstalled,
    hasUpdate,
    showBadge,
    ...compat,
  };
}

export function getUpdateSummary(home, opts = {}) {
  const repoRoot = opts.repoRoot || REPO_ROOT;
  const localPkg = readLocalPackage(repoRoot);
  const state = readUpdateState(home);
  const hostTargets = detectHostTargets({
    home,
    repoRoot,
    infoPlistPath: opts.infoPlistPath,
    appPath: opts.appPath,
    platform: opts.platform,
    cliPkgPath: opts.cliPkgPath,
    cliBinPath: opts.cliBinPath,
    installedDshVersion: opts.installedDshVersion,
    surface: opts.surface,
  });
  const core = buildUpdateCore({ home, opts, localPkg, state, hostTargets });
  return {
    currentVersion: core.currentVersion,
    installedVersion: core.installedVersion,
    runningVersion: core.runningVersion,
    latestVersion: state.latestVersion,
    hasUpdate: core.hasUpdate,
    showBadge: core.showBadge,
    checkIntervalHours: state.checkIntervalHours,
    pendingRestartVersion: core.pendingRestartVersion,
    lastCheckedAt: state.lastCheckedAt,
    lastAttemptAt: state.lastAttemptAt,
    lastStatus: state.lastStatus,
    compatibilityStatus: core.compatibilityStatus,
    compatible: core.compatible,
  };
}

export function getUpdateOperation(opId) {
  const rec = updateOps.get(opId);
  return rec ? { ...rec } : null;
}

export function getPromoteJournalPath(resolvedRoot, sharedStateRoot = DEFAULT_SHARED_STATE_ROOT) {
  const canon = canonicalInstallPath(resolvedRoot);
  const root = path.resolve(sharedStateRoot || DEFAULT_SHARED_STATE_ROOT);
  return path.join(root, `promote-${sha256Hex(canon).slice(0, 12)}.json`);
}

export async function recoverIncompletePromotion(home, repoRoot = REPO_ROOT, opts = {}) {
  const resolvedRoot = path.resolve(repoRoot || REPO_ROOT);
  const sharedRoot = opts.sharedStateRoot || DEFAULT_SHARED_STATE_ROOT;
  const lockRoot = opts.lockRoot || sharedRoot;
  const journalPath = getPromoteJournalPath(resolvedRoot, sharedRoot);
  if (!fs.existsSync(journalPath)) return { recovered: false };

  const lockDir = getApplyLockDir(resolvedRoot, lockRoot);
  const recOpId = `recover-${randomUUID()}`;
  const needLock = opts._alreadyLocked !== true;
  if (needLock && !acquireApplyLock(lockDir, recOpId)) {
    return { recovered: false, skippedBusy: true };
  }

  try {
    if (!fs.existsSync(journalPath)) return { recovered: false };
    let journal;
    try {
      journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
      if (!journal || typeof journal !== 'object' || Array.isArray(journal)) {
        throw new Error('Invalid journal format');
      }
    } catch {
      return {
        recovered: false,
        recoveryRequired: true,
        error: '升级日志损坏无法读取，请人工核对安装目录并清理恢复。',
      };
    }

    const backupDir = typeof journal?.backupDir === 'string' ? journal.backupDir : '';
    const phase = typeof journal?.phase === 'string' ? journal.phase : '';

    if (phase === 'recovery-required') {
      return { recovered: false, recoveryRequired: true, backupDir, error: journal?.error || '' };
    }

    if (!fs.existsSync(resolvedRoot) && backupDir && fs.existsSync(backupDir)) {
      try {
        await verifyUpdatedDir(backupDir);
        fs.renameSync(backupDir, resolvedRoot);
        fsyncDirBestEffort(path.dirname(resolvedRoot));
        fs.rmSync(journalPath, { force: true });
        logAudit('update-recovered', { resolvedRoot, restoredFrom: backupDir, opId: journal?.opId || '' }, home);
        return { recovered: true, restoredFrom: backupDir };
      } catch (err) {
        const msg = `恢复备份目录校验或还原失败：${err?.message || String(err)}`;
        try {
          atomicWrite(journalPath, JSON.stringify({ ...journal, phase: 'recovery-required', error: msg }, null, 2) + '\n', 0o600);
        } catch { /* ignore */ }
        return { recovered: false, recoveryRequired: true, backupDir, error: msg };
      }
    }

    if (phase === 'swapping' && fs.existsSync(resolvedRoot)) {
      if (backupDir && fs.existsSync(backupDir)) {
        let liveValid = false;
        try {
          const pkg = await verifyUpdatedDir(resolvedRoot);
          liveValid = Boolean(journal?.toVersion && pkg.version === journal.toVersion);
        } catch {
          liveValid = false;
        }
        if (liveValid) {
          try {
            writeUpdateState({ pendingRestartVersion: journal.toVersion }, home);
            fs.rmSync(backupDir, { recursive: true, force: true });
            fs.rmSync(journalPath, { force: true });
            fsyncDirBestEffort(path.dirname(resolvedRoot));
            return { recovered: true, finalizedTo: journal.toVersion };
          } catch (err) {
            const msg = `完成切换状态写入或清理失败：${err?.message || String(err)}`;
            try {
              atomicWrite(journalPath, JSON.stringify({ ...journal, phase: 'recovery-required', error: msg }, null, 2) + '\n', 0o600);
            } catch { /* ignore */ }
            return { recovered: false, recoveryRequired: true, backupDir, error: msg };
          }
        }
        try {
          await verifyUpdatedDir(backupDir);
          const corruptDir = `${resolvedRoot}.corrupt-${Date.now()}`;
          fs.renameSync(resolvedRoot, corruptDir);
          fs.renameSync(backupDir, resolvedRoot);
          fsyncDirBestEffort(path.dirname(resolvedRoot));
          try { fs.rmSync(corruptDir, { recursive: true, force: true }); } catch { /* ignore */ }
          fs.rmSync(journalPath, { force: true });
          logAudit('update-recovered', { resolvedRoot, restoredFrom: backupDir, opId: journal?.opId || '' }, home);
          return { recovered: true, restoredFrom: backupDir };
        } catch (rbErr) {
          const msg = `损坏安装目录回滚失败：${rbErr?.message || String(rbErr)}`;
          try {
            atomicWrite(journalPath, JSON.stringify({ ...journal, phase: 'recovery-required', error: msg }, null, 2) + '\n', 0o600);
          } catch { /* ignore */ }
          return { recovered: false, recoveryRequired: true, backupDir, error: msg };
        }
      } else {
        try {
          const pkg = await verifyUpdatedDir(resolvedRoot);
          const matchesTo = Boolean(journal?.toVersion && pkg.version === journal.toVersion);
          const matchesFrom = Boolean(journal?.fromVersion && pkg.version === journal.fromVersion);
          if (!matchesTo && !matchesFrom) {
            throw new Error(`安装目录版本 (${pkg.version}) 与升级日志 (${journal?.fromVersion || '?'} -> ${journal?.toVersion || '?'}) 不一致`);
          }
          if (matchesTo) {
            writeUpdateState({ pendingRestartVersion: journal.toVersion }, home);
          }
          fs.rmSync(journalPath, { force: true });
          fsyncDirBestEffort(path.dirname(resolvedRoot));
          return matchesTo
            ? { recovered: true, finalizedTo: journal.toVersion }
            : { recovered: true, restoredFrom: resolvedRoot };
        } catch (err) {
          const msg = `升级日志缺少备份目录且当前安装目录校验失败：${err?.message || String(err)}`;
          return { recovered: false, recoveryRequired: true, backupDir, error: msg };
        }
      }
    }

    return {
      recovered: false,
      recoveryRequired: true,
      backupDir,
      error: `检测到未完成或异常的升级日志状态（phase=${phase || 'unknown'}），请人工核对安装目录并清理恢复。`,
    };
  } finally {
    if (needLock) releaseApplyLock(lockDir, recOpId);
  }
}

export async function getUpdateSnapshot(home, opts = {}) {
  const repoRoot = opts.repoRoot || REPO_ROOT;
  await recoverIncompletePromotion(home, repoRoot, opts);
  const repoSlug = opts.repoSlug || REPO_SLUG;
  const defaultBranch = opts.branch || DEFAULT_BRANCH;
  const localPkg = readLocalPackage(repoRoot);
  const hostTargets = detectHostTargets({
    home,
    repoRoot,
    infoPlistPath: opts.infoPlistPath,
    appPath: opts.appPath,
    platform: opts.platform,
    cliPkgPath: opts.cliPkgPath,
    cliBinPath: opts.cliBinPath,
    installedDshVersion: opts.installedDshVersion,
    surface: opts.surface,
  });
  const install = await inspectInstall(repoRoot, { fresh: opts.freshInstall, execGit: opts.execGit });
  const state = readUpdateState(home);
  const core = buildUpdateCore({ home, opts, localPkg, state, hostTargets });

  let operation = null;
  if (opts.requestedOpId) {
    operation = getUpdateOperation(opts.requestedOpId) || {
      opId: opts.requestedOpId,
      status: 'not_found',
      code: 'OP_NOT_FOUND',
      error: '操作记录不存在或已过期',
    };
  } else {
    const activeOp = activeOpId ? getUpdateOperation(activeOpId) : null;
    operation = activeOp || (lastOpSummary ? { ...lastOpSummary } : null);
  }

  return {
    currentVersion: core.currentVersion,
    installedVersion: core.installedVersion,
    runningVersion: core.runningVersion,
    dshTarget: localPkg.dshTarget,
    dshCliTarget: localPkg.dshCliTarget,
    installedDshVersion: hostTargets.detectedVersion,
    hostSurface: hostTargets.surface,
    compatible: core.compatible,
    compatibilityStatus: core.compatibilityStatus,
    compatibilityNote: core.compatibilityNote,
    repoSlug,
    branch: install.branch || defaultBranch,
    installMode: install.installMode,
    inspectOk: install.inspectOk,
    inspectError: install.inspectError,
    dirty: install.dirty,
    originUrl: install.originUrl,
    checkIntervalHours: state.checkIntervalHours,
    lastCheckedAt: state.lastCheckedAt,
    lastAttemptAt: state.lastAttemptAt,
    lastStatus: state.lastStatus,
    lastError: state.lastError,
    latestVersion: state.latestVersion,
    latestDshTarget: state.latestDshTarget,
    latestDshCliTarget: state.latestDshCliTarget,
    latestSource: state.latestSource,
    commitSha: state.commitSha,
    releaseNotes: state.releaseNotes,
    releaseUrl: state.releaseUrl || defaultReleaseUrl(repoSlug, defaultBranch),
    ignoredVersion: state.ignoredVersion,
    pendingRestartVersion: core.pendingRestartVersion,
    hasUpdate: core.hasUpdate,
    showBadge: core.showBadge,
    checking: checkInFlight,
    updating: updateInFlight,
    operation,
  };
}

export function setUpdatePolicy({ checkIntervalHours } = {}, home) {
  if (typeof checkIntervalHours !== 'number' || !Number.isInteger(checkIntervalHours) || !VALID_INTERVAL_HOURS.has(checkIntervalHours)) {
    const err = new Error('checkIntervalHours must be one of 0, 12, 24, 168');
    err.status = 400;
    throw err;
  }
  return writeUpdateState({ checkIntervalHours }, home);
}

export function setIgnoredVersion(version, home) {
  if (typeof version !== 'string') {
    const err = new Error('version must be a string');
    err.status = 400;
    throw err;
  }
  const trimmed = version.trim();
  if (trimmed && !parseSemver(trimmed)) {
    const err = new Error(`Invalid semver version: ${trimmed}`);
    err.status = 400;
    throw err;
  }
  return writeUpdateState({ ignoredVersion: trimmed }, home);
}

function assertAllowedUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    const err = new Error(`Invalid URL: ${rawUrl}`);
    err.code = 'DISALLOWED_HOST';
    throw err;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    const err = new Error(`Disallowed host: ${parsed.hostname}`);
    err.code = 'DISALLOWED_HOST';
    throw err;
  }
  return parsed;
}

function getHeaderValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return Array.isArray(v) ? String(v[0] || '') : String(v || '');
  }
  return '';
}

function assertAllowedPinnedRedirect(rawUrl, pinnedRepoSha) {
  if (!pinnedRepoSha) return;
  const { repoSlug, sha, kind } = pinnedRepoSha;
  const parsed = assertAllowedUrl(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const p = parsed.pathname;

  if (kind === 'manifest') {
    if (host === 'raw.githubusercontent.com' && p === `/${repoSlug}/${sha}/package.json`) {
      return;
    }
    if (
      host === 'api.github.com'
      && p === `/repos/${repoSlug}/contents/package.json`
      && parsed.searchParams.get('ref') === sha
    ) {
      return;
    }
    const err = new Error(`Disallowed redirect for pinned manifest: ${rawUrl}`);
    err.code = 'DISALLOWED_REDIRECT';
    throw err;
  }

  if (kind === 'tarball') {
    if (
      host === 'codeload.github.com'
      && (p === `/${repoSlug}/tar.gz/${sha}` || p === `/${repoSlug}/legacy.tar.gz/${sha}`)
    ) {
      return;
    }
    const err = new Error(`Disallowed redirect for pinned tarball: ${rawUrl}`);
    err.code = 'DISALLOWED_REDIRECT';
    throw err;
  }

  const err = new Error(`Disallowed redirect for pinned commit (${kind || 'unknown'}): ${rawUrl}`);
  err.code = 'DISALLOWED_REDIRECT';
  throw err;
}

async function safeFetch(url, { fetchImpl = globalThis.fetch, timeoutMs = 6500, headers = {}, pinnedRepoSha = null } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is not available in this runtime');
  }
  let currentUrl = assertAllowedUrl(url).toString();
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
    const res = await fetchImpl(currentUrl, {
      redirect: 'manual',
      headers: {
        'user-agent': 'dsh-purge-tank-updater',
        ...headers,
      },
      ...(signal ? { signal } : {}),
    });

    if (typeof res?.url === 'string' && res.url) {
      assertAllowedUrl(res.url);
      if (pinnedRepoSha) assertAllowedPinnedRedirect(res.url, pinnedRepoSha);
    }

    if (res?.status >= 300 && res?.status < 400) {
      const location = getHeaderValue(res.headers, 'location');
      if (!location) throw new Error(`Redirect (${res.status}) missing location header`);
      const nextUrl = new URL(location, currentUrl).toString();
      assertAllowedUrl(nextUrl);
      if (pinnedRepoSha) assertAllowedPinnedRedirect(nextUrl, pinnedRepoSha);
      currentUrl = nextUrl;
      continue;
    }

    return res;
  }
  throw new Error('Too many redirects');
}

async function readJsonResponse(res) {
  if (typeof res.json === 'function') return await res.json();
  if (typeof res.text === 'function') return JSON.parse(await res.text());
  throw new Error('Response body is unreadable');
}

function normalizeRemotePackage(rawPkg) {
  if (!rawPkg || typeof rawPkg !== 'object' || Array.isArray(rawPkg)) {
    throw new Error('Remote package.json is invalid');
  }
  if (rawPkg.name !== 'dsh-purge-tank') {
    throw new Error(`Unexpected remote package name: ${rawPkg.name}`);
  }
  if (!parseSemver(rawPkg.version)) {
    throw new Error(`Invalid remote version: ${rawPkg.version}`);
  }
  return {
    version: rawPkg.version.trim(),
    dshTarget: typeof rawPkg.dshTarget === 'string' ? rawPkg.dshTarget.trim() : '',
    dshCliTarget: typeof rawPkg.dshCliTarget === 'string' ? rawPkg.dshCliTarget.trim() : '',
  };
}

async function resolveBranchCommitSha({ fetchImpl, timeoutMs, repoSlug, branch }) {
  try {
    const res = await safeFetch(
      `https://api.github.com/repos/${repoSlug}/commits/${encodeURIComponent(branch)}`,
      {
        fetchImpl,
        timeoutMs: Math.min(timeoutMs, 4000),
        headers: { accept: 'application/vnd.github+json' },
      },
    );
    if (res?.ok) {
      const payload = await readJsonResponse(res);
      if (typeof payload?.sha === 'string' && SHA1_HEX_RE.test(payload.sha.trim())) {
        return payload.sha.trim().toLowerCase();
      }
    }
  } catch { /* best-effort */ }
  return '';
}

function decodeGithubContentsJson(payload) {
  if (typeof payload?.content === 'string') {
    const decoded = Buffer.from(payload.content, 'base64').toString('utf8');
    return JSON.parse(decoded);
  }
  return payload;
}

export async function fetchRemoteMetadata({
  fetchImpl = globalThis.fetch,
  timeoutMs = 6500,
  repoSlug = REPO_SLUG,
  branch = DEFAULT_BRANCH,
  requireCommitPin = false,
} = {}) {
  const cleanSlug = assertValidRepoSlug(repoSlug);
  const commitSha = await resolveBranchCommitSha({ fetchImpl, timeoutMs, repoSlug: cleanSlug, branch });

  if (requireCommitPin && !SHA1_HEX_RE.test(commitSha)) {
    throw new Error('无法解析分支最新提交 SHA（commit pin required）');
  }

  const mirrors = commitSha
    ? [
        {
          source: 'raw.githubusercontent-commit',
          url: `https://raw.githubusercontent.com/${cleanSlug}/${commitSha}/package.json`,
          decode: async (res) => readJsonResponse(res),
        },
        {
          source: 'github-api-commit',
          url: `https://api.github.com/repos/${cleanSlug}/contents/package.json?ref=${encodeURIComponent(commitSha)}`,
          decode: async (res) => decodeGithubContentsJson(await readJsonResponse(res)),
        },
      ]
    : [
        {
          source: 'jsdelivr',
          url: `https://cdn.jsdelivr.net/gh/${cleanSlug}@${branch}/package.json`,
          decode: async (res) => readJsonResponse(res),
        },
        {
          source: 'raw.githubusercontent',
          url: `https://raw.githubusercontent.com/${cleanSlug}/${branch}/package.json`,
          decode: async (res) => readJsonResponse(res),
        },
        {
          source: 'github-api',
          url: `https://api.github.com/repos/${cleanSlug}/contents/package.json?ref=${encodeURIComponent(branch)}`,
          decode: async (res) => decodeGithubContentsJson(await readJsonResponse(res)),
        },
      ];

  const pinnedRepoSha = commitSha ? { repoSlug: cleanSlug, sha: commitSha, kind: 'manifest' } : null;
  const errors = [];
  for (const mirror of mirrors) {
    try {
      const res = await safeFetch(mirror.url, { fetchImpl, timeoutMs, pinnedRepoSha });
      if (!res?.ok) {
        throw new Error(`HTTP ${res?.status ?? 'error'}`);
      }
      const rawPkg = await mirror.decode(res);
      const pkg = normalizeRemotePackage(rawPkg);

      let releaseNotes = '';
      let releaseUrl = defaultReleaseUrl(cleanSlug, branch);
      try {
        const relRes = await safeFetch(`https://api.github.com/repos/${cleanSlug}/releases/latest`, {
          fetchImpl,
          timeoutMs: Math.min(timeoutMs, 4000),
          headers: { accept: 'application/vnd.github+json' },
        });
        if (relRes?.ok) {
          const rel = await readJsonResponse(relRes);
          if (rel?.tag_name && compareSemver(String(rel.tag_name), pkg.version) === 0) {
            if (typeof rel.body === 'string') releaseNotes = rel.body.slice(0, 1200);
            if (typeof rel.html_url === 'string' && rel.html_url.startsWith(`https://github.com/${cleanSlug}`)) {
              releaseUrl = rel.html_url;
            }
          }
        }
      } catch { /* release notes are best-effort */ }

      return {
        source: mirror.source,
        version: pkg.version,
        dshTarget: pkg.dshTarget,
        dshCliTarget: pkg.dshCliTarget,
        commitSha,
        releaseNotes,
        releaseUrl,
      };
    } catch (err) {
      errors.push(`${mirror.source}: ${err?.message || String(err)}`);
    }
  }

  throw new Error(errors.join('; ') || 'All update mirrors failed');
}

export async function checkForUpdates(opts = {}) {
  const {
    home,
    mode = 'manual',
    force = false,
    fetchImpl = globalThis.fetch,
    timeoutMs = 6500,
    repoSlug = REPO_SLUG,
    branch = DEFAULT_BRANCH,
    requireCommitPin = false,
    now = Date.now(),
  } = opts;

  const state = readUpdateState(home);
  if (mode === 'auto' && !force) {
    if (state.checkIntervalHours === 0) {
      return {
        ok: true,
        checked: false,
        skipped: 'disabled',
        networkError: '',
        update: await getUpdateSnapshot(home, opts),
      };
    }
    if (state.lastStatus === 'error' && state.lastAttemptAt) {
      const attemptTs = Date.parse(state.lastAttemptAt);
      const cooldownMs = Math.min(Math.max(state.checkIntervalHours, 1) * 3600_000, 6 * 3600_000);
      if (Number.isFinite(attemptTs) && now - attemptTs < cooldownMs) {
        return {
          ok: true,
          checked: false,
          skipped: 'backoff',
          networkError: '',
          update: await getUpdateSnapshot(home, opts),
        };
      }
    }
    if (!isCheckDue(state, now)) {
      return {
        ok: true,
        checked: false,
        skipped: 'not-due',
        networkError: '',
        update: await getUpdateSnapshot(home, opts),
      };
    }
  }

  const cleanSlug = assertValidRepoSlug(repoSlug);
  const stateKey = `${getUpdateStatePath(home)}|${cleanSlug}|${branch}|${requireCommitPin ? 'pin' : 'any'}`;
  if (activeCheckPromises.has(stateKey)) {
    const shared = await activeCheckPromises.get(stateKey);
    return {
      ...shared,
      update: await getUpdateSnapshot(home, opts),
    };
  }

  const runCheck = (async () => {
    checkInFlight = true;
    const attemptIso = new Date(now).toISOString();
    try {
      const meta = await fetchRemoteMetadata({
        fetchImpl,
        timeoutMs,
        repoSlug: cleanSlug,
        branch,
        requireCommitPin: Boolean(requireCommitPin),
      });
      writeUpdateState({
        lastCheckedAt: attemptIso,
        lastAttemptAt: attemptIso,
        lastStatus: 'ok',
        lastError: '',
        latestVersion: meta.version,
        latestDshTarget: meta.dshTarget,
        latestDshCliTarget: meta.dshCliTarget || '',
        latestSource: meta.source,
        commitSha: meta.commitSha || '',
        releaseNotes: meta.releaseNotes,
        releaseUrl: meta.releaseUrl,
      }, home);
      const pinnedMeta = {
        sha: meta.commitSha || '',
        version: meta.version,
        dshTarget: meta.dshTarget || '',
        dshCliTarget: meta.dshCliTarget || '',
      };
      return {
        ok: true,
        checked: true,
        commitSha: pinnedMeta.sha,
        pinnedMeta,
        networkError: '',
      };
    } catch (err) {
      const networkError = `暂时无法连接更新源（不影响正常使用）：${err?.message || String(err)}`;
      writeUpdateState({
        lastAttemptAt: attemptIso,
        lastStatus: 'error',
        lastError: networkError,
      }, home);
      return {
        ok: true,
        checked: false,
        commitSha: '',
        pinnedMeta: null,
        networkError,
      };
    } finally {
      checkInFlight = false;
    }
  })();

  activeCheckPromises.set(stateKey, runCheck);
  let result;
  try {
    result = await runCheck;
  } finally {
    if (activeCheckPromises.get(stateKey) === runCheck) {
      activeCheckPromises.delete(stateKey);
    }
  }
  return {
    ...result,
    update: await getUpdateSnapshot(home, opts),
  };
}

export async function verifyUpdatedDir(dir, { beforeImportCheck } = {}) {
  const { pkg, entryFile, packageRoot } = await verifyPackageManifestAndAssets(dir, { allowRootSymlink: false });
  if (typeof beforeImportCheck === 'function') {
    await beforeImportCheck(pkg);
  }
  await verifyPackageEntryImport(entryFile, packageRoot, pkg);
  return pkg;
}

async function downloadBounded(res, maxBytes = MAX_TARBALL_BYTES) {
  const rawLen = getHeaderValue(res.headers, 'content-length');
  const lenHeader = rawLen !== '' ? Number(rawLen) : NaN;
  if (rawLen !== '' && (!Number.isFinite(lenHeader) || lenHeader < 0 || lenHeader > maxBytes)) {
    throw new Error('更新包体积超过 20MB 安全上限');
  }

  if (res?.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
        total += buf.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch { /* ignore */ }
          throw new Error('更新包体积超过 20MB 安全上限');
        }
        chunks.push(buf);
      }
    } finally {
      try { reader.releaseLock(); } catch { /* ignore */ }
    }
    return Buffer.concat(chunks, total);
  }

  if (res?.body && typeof res.body[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        if (typeof res.body.destroy === 'function') {
          try { res.body.destroy(); } catch { /* ignore */ }
        }
        throw new Error('更新包体积超过 20MB 安全上限');
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks, total);
  }

  throw new Error('更新包响应缺少流式 body');
}

function parseTarNumber(buf, start, length) {
  const slice = buf.subarray(start, start + length);
  if (slice.length > 0 && (slice[0] & 0x80) !== 0) {
    let val = 0;
    for (let i = 1; i < slice.length; i += 1) {
      val = val * 256 + slice[i];
    }
    return val;
  }
  const str = slice.toString('ascii').replace(/\0.*$/, '').trim();
  if (!str) return 0;
  if (!/^[0-7]+$/.test(str)) {
    throw new Error(`Invalid tar octal field: ${str}`);
  }
  return parseInt(str, 8);
}

function verifyTarChecksum(header) {
  const expected = parseTarNumber(header, 148, 8);
  let sum = 0;
  for (let i = 0; i < 512; i += 1) {
    sum += (i >= 148 && i < 156) ? 0x20 : header[i];
  }
  if (sum !== expected) {
    throw new Error('Tar header checksum mismatch');
  }
}

function parsePaxRecords(dataBuf) {
  const records = Object.create(null);
  const text = dataBuf.toString('utf8');
  let pos = 0;
  while (pos < text.length) {
    const spaceIdx = text.indexOf(' ', pos);
    if (spaceIdx < 0) break;
    const len = Number(text.slice(pos, spaceIdx));
    if (!Number.isInteger(len) || len <= 0) break;
    const recordEnd = pos + len;
    const record = text.slice(spaceIdx + 1, recordEnd).replace(/\n$/, '');
    const eqIdx = record.indexOf('=');
    if (eqIdx > 0) {
      const k = record.slice(0, eqIdx);
      const v = record.slice(eqIdx + 1);
      records[k] = v;
    }
    pos = recordEnd;
  }
  return records;
}

function validateAndSplitTarPath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath) {
    throw new Error('Tar entry has empty path');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\') || rawPath.includes(':') || rawPath.startsWith('/')) {
    throw new Error(`Unsafe tar entry path: ${rawPath}`);
  }
  const trimmed = rawPath.replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error(`Unsafe tar entry path: ${rawPath}`);
  }
  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Path traversal or invalid segment in tar entry: ${rawPath}`);
    }
  }
  return segments;
}

export function parseTarArchive(tarBuf) {
  if (!Buffer.isBuffer(tarBuf) || tarBuf.length < 512) {
    throw new Error('Invalid tar archive buffer');
  }
  if (tarBuf.byteLength > MAX_EXPANDED_BYTES) {
    throw new Error('Expanded tar payload exceeds 50MB limit');
  }
  let offset = 0;
  let paxNext = null;
  let sawExplicitRootDir = false;
  const topDirs = new Set();
  const seenRelPaths = new Set();
  const entries = [];
  let rawHeaderCount = 0;
  let totalRegularBytes = 0;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    offset += 512;

    if (header.every((b) => b === 0)) {
      break;
    }

    rawHeaderCount += 1;
    if (rawHeaderCount > MAX_TAR_HEADERS) {
      throw new Error(`Tar archive exceeds ${MAX_TAR_HEADERS} headers limit`);
    }

    verifyTarChecksum(header);

    const namePart = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefixPart = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const mode = parseTarNumber(header, 100, 8);
    let size = parseTarNumber(header, 124, 12);
    const rawType = header[156];
    const typeFlag = rawType === 0 ? '0' : String.fromCharCode(rawType);

    if (paxNext && paxNext.size !== undefined) {
      const paxSize = Number(paxNext.size);
      if (!Number.isInteger(paxSize) || paxSize < 0) {
        throw new Error(`Invalid PAX size: ${paxNext.size}`);
      }
      size = paxSize;
    }

    if (size < 0 || offset + size > tarBuf.length) {
      throw new Error('Truncated tar entry payload');
    }

    const payload = tarBuf.subarray(offset, offset + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    if (typeFlag === 'x') {
      if (size > MAX_PAX_BYTES) {
        throw new Error(`PAX header payload exceeds ${MAX_PAX_BYTES} bytes limit`);
      }
      paxNext = parsePaxRecords(payload);
      continue;
    }
    if (typeFlag === 'g') {
      if (size > 1024) {
        throw new Error('Unsupported global PAX header');
      }
      const recs = parsePaxRecords(payload);
      const keys = Object.keys(recs);
      if (
        keys.length !== 1
        || !Object.hasOwn(recs, 'comment')
        || !/^[0-9a-f]{40,64}$/i.test(recs.comment)
      ) {
        throw new Error('Unsupported global PAX header');
      }
      // Inert git-archive commit SHA comment only; never apply global overrides.
      continue;
    }

    if (typeFlag !== '0' && typeFlag !== '5') {
      throw new Error(`Disallowed tar entry type "${typeFlag}" (symlinks/hardlinks/devices/longlinks rejected)`);
    }

    const rawPath = (paxNext?.path) || (prefixPart ? `${prefixPart}/${namePart}` : namePart);
    paxNext = null;

    if (entries.length >= MAX_TAR_ENTRIES) {
      throw new Error(`Tar archive exceeds ${MAX_TAR_ENTRIES} entries limit`);
    }

    const segments = validateAndSplitTarPath(rawPath);
    topDirs.add(segments[0]);
    if (topDirs.size > 1) {
      throw new Error('Tar archive must contain exactly one top-level directory');
    }

    const relPath = segments.slice(1).join('/');
    if (!relPath) {
      if (typeFlag !== '5') {
        throw new Error('Tar archive root entry must be a directory');
      }
      sawExplicitRootDir = true;
      continue; // top-level directory entry itself
    }

    if (seenRelPaths.has(relPath)) {
      throw new Error(`Duplicate tar entry path: ${relPath}`);
    }
    seenRelPaths.add(relPath);

    if (typeFlag === '0') {
      totalRegularBytes += size;
      if (totalRegularBytes > MAX_EXPANDED_BYTES) {
        throw new Error('Expanded tar payload exceeds 50MB limit');
      }
    }

    entries.push({
      relPath,
      type: typeFlag === '5' ? 'dir' : 'file',
      mode,
      data: typeFlag === '0' ? Buffer.from(payload) : null,
    });
  }

  if (!sawExplicitRootDir || topDirs.size !== 1 || entries.length === 0) {
    throw new Error('Tar archive missing valid single root directory');
  }

  return {
    rootDirName: [...topDirs][0],
    entries,
  };
}

function writeValidatedTarToDir(parsedTar, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  const createdDirs = new Set([targetDir]);

  const trackDirTree = (dirPath) => {
    let cur = dirPath;
    while (cur && cur.length >= targetDir.length) {
      createdDirs.add(cur);
      if (cur === targetDir) break;
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  };

  for (const entry of parsedTar.entries) {
    const dest = assertSafeRelativeEntry(targetDir, entry.relPath);
    if (entry.type === 'dir') {
      fs.mkdirSync(dest, { recursive: true });
      trackDirTree(dest);
    } else {
      const parentDir = path.dirname(dest);
      fs.mkdirSync(parentDir, { recursive: true });
      trackDirTree(parentDir);
      const fileMode = (entry.mode & 0o111) ? 0o755 : 0o644;
      const fd = fs.openSync(dest, 'w', fileMode);
      try {
        fs.writeFileSync(fd, entry.data);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
  }

  for (const dir of [...createdDirs].sort((a, b) => b.length - a.length)) {
    fsyncDirBestEffort(dir);
  }
}

export function getApplyLockDir(repoRoot = REPO_ROOT, lockRoot = DEFAULT_SHARED_STATE_ROOT) {
  const canon = canonicalInstallPath(repoRoot);
  return path.join(lockRoot || DEFAULT_SHARED_STATE_ROOT, `apply-${sha256Hex(canon).slice(0, 16)}.lockdir`);
}

const activeLockHandles = new Map();

function acquireApplyLock(lockDir, opId) {
  const handle = tryAcquireOsLock(`${lockDir}.sqlite`);
  if (!handle) return false;
  activeLockHandles.set(opId, handle);
  return true;
}

function releaseApplyLock(_lockDir, opId) {
  const handle = activeLockHandles.get(opId);
  if (!handle) return;
  activeLockHandles.delete(opId);
  handle.release();
}

function assertMatchesPinnedMeta(pkg, pinnedMeta, sourceLabel = 'artifact') {
  const expVer = String(pinnedMeta?.version || '').trim();
  const expTarget = String(pinnedMeta?.dshTarget || '').trim();
  const expCliTarget = String(pinnedMeta?.dshCliTarget || '').trim();
  const gotVer = String(pkg?.version || '').trim();
  const gotTarget = String(pkg?.dshTarget || '').trim();
  const gotCliTarget = String(pkg?.dshCliTarget || '').trim();
  if (gotVer !== expVer || gotTarget !== expTarget || gotCliTarget !== expCliTarget) {
    const err = new Error(
      `Artifact mismatch: remote metadata ${expVer}/${expTarget}/${expCliTarget} vs ${sourceLabel} ${gotVer}/${gotTarget}/${gotCliTarget}`,
    );
    err.status = 409;
    err.code = 'ARTIFACT_MISMATCH';
    throw err;
  }
}

export async function applyUpdate(opts = {}) {
  const {
    home,
    repoRoot = REPO_ROOT,
    repoSlug = REPO_SLUG,
    branch = DEFAULT_BRANCH,
    fetchImpl = globalThis.fetch,
    execGit,
  } = opts;

  const resolvedRoot = path.resolve(repoRoot);
  const sharedRoot = opts.sharedStateRoot || DEFAULT_SHARED_STATE_ROOT;
  const lockRoot = opts.lockRoot || sharedRoot;
  const opId = opts._opId || randomUUID();

  if (!opts._bgOwned && updateInFlight) {
    return {
      ok: false,
      status: 409,
      code: 'UPDATE_IN_FLIGHT',
      error: '更新正在进行中，请稍候。',
      update: await getUpdateSnapshot(home, opts),
    };
  }

  const lockDir = getApplyLockDir(resolvedRoot, lockRoot);
  if (!acquireApplyLock(lockDir, opId)) {
    return {
      ok: false,
      status: 409,
      code: 'UPDATE_IN_FLIGHT',
      error: '另一个更新进程正在执行，请稍候。',
      update: await getUpdateSnapshot(home, opts),
    };
  }

  let result;
  let snapshotOpts = opts;
  updateInFlight = true;
  activeOpId = opId;

  try {
    const recovery = await recoverIncompletePromotion(home, resolvedRoot, {
      ...opts,
      sharedStateRoot: sharedRoot,
      lockRoot,
      _alreadyLocked: true,
    });
    if (recovery.recoveryRequired || recovery.error) {
      result = {
        ok: false,
        status: 409,
        code: 'RECOVERY_REQUIRED',
        error: recovery.error || `检测到未完成的更新恢复状态，请先检查备份目录 ${recovery.backupDir || ''}`,
      };
    } else {
      const cleanSlug = assertValidRepoSlug(repoSlug);
      const localPkg = readLocalPackage(resolvedRoot);
      const installedVersion = localPkg.version;
      const hostTargets = detectHostTargets({
        home,
        repoRoot: resolvedRoot,
        infoPlistPath: opts.infoPlistPath,
        appPath: opts.appPath,
        platform: opts.platform,
        cliPkgPath: opts.cliPkgPath,
        cliBinPath: opts.cliBinPath,
        installedDshVersion: opts.installedDshVersion,
        surface: opts.surface,
      });

      const requireCommitPin = opts.requireCommitPin ?? !(opts.allowLocalRemoteForTest || opts.allowBranchTarballForTest);
      const checkRes = await checkForUpdates({
        ...opts,
        repoRoot: resolvedRoot,
        repoSlug: cleanSlug,
        requireCommitPin,
        mode: 'manual',
        force: true,
      });
      const pinnedMeta = checkRes.pinnedMeta;

      if (!checkRes.checked || !pinnedMeta) {
        result = {
          ok: false,
          status: 502,
          code: 'CHECK_FAILED',
          error: checkRes.networkError || '无法连接更新源，请稍后重试。',
        };
      } else if (checkRes.update.pendingRestartVersion && installedVersion
        && compareSemver(checkRes.update.pendingRestartVersion, installedVersion) === 0) {
        result = {
          ok: true,
          applied: false,
          reason: 'pending-restart',
          message: `v${installedVersion} 已安装，请重启 DeepSeek Harness 后再继续。`,
        };
      } else if (!isNewerVersion(pinnedMeta.version, installedVersion)) {
        result = {
          ok: true,
          applied: false,
          reason: 'up-to-date',
          message: '当前已是最新版本',
        };
      } else {
        const metaCompat = evaluateCompatibility(
          { dshTarget: pinnedMeta.dshTarget, dshCliTarget: pinnedMeta.dshCliTarget },
          hostTargets,
          localPkg.dshTarget,
        );
        if (metaCompat.compatibilityStatus === 'unknown') {
          result = {
            ok: false,
            status: 409,
            code: 'UNKNOWN_TARGET',
            error: metaCompat.compatibilityNote || '无法确认目标宿主兼容性，已中止自动更新。',
          };
        } else if (!metaCompat.compatible) {
          result = {
            ok: false,
            status: 409,
            code: 'INCOMPATIBLE_TARGET',
            error: metaCompat.compatibilityNote || '新版本目标宿主与当前 DSH 不兼容，已中止自动更新。',
          };
        } else {
          const fromVersion = installedVersion;
          const install = await inspectInstall(resolvedRoot, { fresh: true, execGit });
          snapshotOpts = { ...opts, repoRoot: resolvedRoot, freshInstall: true };

          if (install.installMode === 'git') {
            if (!install.inspectOk) {
              result = {
                ok: false,
                status: 409,
                code: 'GIT_INSPECT_FAILED',
                error: `无法安全检查本地 git 状态：${install.inspectError || 'git inspect failed'}`,
              };
            } else if (install.dirty) {
              result = {
                ok: false,
                status: 409,
                code: 'DIRTY_WORKTREE',
                error: '本地仓库存在未提交改动，已中止自动更新以保护你的代码。',
              };
            } else if (install.branch !== branch) {
              result = {
                ok: false,
                status: 409,
                code: 'BRANCH_MISMATCH',
                error: `当前处于 ${install.branch || '(detached)'} 分支，仅支持在 ${branch} 分支执行一键更新。`,
              };
            } else if (!isTrustedOriginUrl(install.originUrl, cleanSlug, { allowLocalRemote: opts.allowLocalRemoteForTest === true })) {
              result = {
                ok: false,
                status: 409,
                code: 'UNTRUSTED_REMOTE',
                error: `拒绝从未知远程仓库更新：${install.originUrl || 'missing origin'}`,
              };
            } else {
              const runGit = execGit || defaultExecGit;
              let tmpStageParent = '';
              let stagedDir = '';
              let worktreeAdded = false;
              try {
                const preMergeSha = String(
                  await runGit(['rev-parse', 'HEAD'], { cwd: resolvedRoot, timeout: 5000 }),
                ).trim();
                if (!SHA1_HEX_RE.test(preMergeSha)) {
                  throw new Error(`Invalid HEAD commit SHA: ${preMergeSha}`);
                }

                await runGit(['fetch', '--tags', 'origin', branch], { cwd: resolvedRoot, timeout: 25000 });
                const targetSha = String(
                  await runGit(['rev-parse', 'FETCH_HEAD'], { cwd: resolvedRoot, timeout: 5000 }),
                ).trim();
                if (!SHA1_HEX_RE.test(targetSha)) {
                  throw new Error(`Invalid FETCH_HEAD commit SHA: ${targetSha}`);
                }

                const needGitCommitPin = opts.requireCommitPin ?? !opts.allowLocalRemoteForTest;
                if ((pinnedMeta.sha || needGitCommitPin)
                  && (!pinnedMeta.sha || pinnedMeta.sha.toLowerCase() !== targetSha.toLowerCase())) {
                  const err = new Error(`Commit mismatch: remote metadata ${pinnedMeta.sha || 'missing'} vs git FETCH_HEAD ${targetSha}`);
                  err.status = 409;
                  err.code = 'ARTIFACT_MISMATCH';
                  throw err;
                }

                const candidatePkgRaw = await runGit(['show', `${targetSha}:package.json`], { cwd: resolvedRoot, timeout: 5000 });
                const candidatePkg = JSON.parse(String(candidatePkgRaw));
                if (candidatePkg?.name !== 'dsh-purge-tank' || !parseSemver(candidatePkg?.version)) {
                  throw new Error('Candidate git commit contains invalid package.json');
                }
                assertMatchesPinnedMeta(candidatePkg, pinnedMeta, 'git');
                if (!isNewerVersion(candidatePkg.version, installedVersion)) {
                  result = {
                    ok: true,
                    applied: false,
                    reason: 'up-to-date',
                    message: '当前已是最新版本',
                  };
                } else {
                  const candCompat = evaluateCompatibility(
                    { dshTarget: candidatePkg.dshTarget, dshCliTarget: candidatePkg.dshCliTarget },
                    hostTargets,
                    localPkg.dshTarget,
                  );
                  if (candCompat.compatibilityStatus !== 'compatible') {
                    const err = new Error(candCompat.compatibilityNote);
                    err.status = 409;
                    err.code = candCompat.compatibilityStatus === 'unknown' ? 'UNKNOWN_TARGET' : 'INCOMPATIBLE_TARGET';
                    throw err;
                  }

                  tmpStageParent = fs.mkdtempSync(path.join(path.dirname(resolvedRoot), `.dshtank-git-stage-${opId}-`));
                  stagedDir = path.join(tmpStageParent, 'staged');
                  await runGit(['worktree', 'add', '--detach', stagedDir, targetSha], {
                    cwd: resolvedRoot,
                    timeout: 25000,
                  });
                  worktreeAdded = true;
                  await verifyUpdatedDir(stagedDir, {
                    beforeImportCheck: (pkg) => assertMatchesPinnedMeta(pkg, pinnedMeta, 'git-stage'),
                  });

                  const recheck = await inspectInstall(resolvedRoot, { fresh: true, execGit });
                  if (!recheck.inspectOk || recheck.dirty || recheck.branch !== branch) {
                    const err = new Error('工作区状态在校验期间发生变化，已中止合并。');
                    err.status = 409;
                    err.code = !recheck.inspectOk ? 'GIT_INSPECT_FAILED' : (recheck.dirty ? 'DIRTY_WORKTREE' : 'BRANCH_MISMATCH');
                    throw err;
                  }
                  const preNow = String(
                    await runGit(['rev-parse', 'HEAD'], { cwd: resolvedRoot, timeout: 5000 }),
                  ).trim();
                  if (preNow !== preMergeSha) {
                    const err = new Error(`HEAD 在合并前发生变化 (${preMergeSha} -> ${preNow})，已中止合并。`);
                    err.status = 409;
                    err.code = 'HEAD_CHANGED';
                    throw err;
                  }

                  let mergeAttempted = false;
                  let newPkg;
                  try {
                    mergeAttempted = true;
                    await runGit(['merge', '--ff-only', targetSha], { cwd: resolvedRoot, timeout: 25000 });
                    inspectCache.delete(resolvedRoot);

                    if (typeof opts._onAfterGitMerge === 'function') {
                      await opts._onAfterGitMerge({ resolvedRoot, preMergeSha, targetSha });
                    }

                    const postHead = String(
                      await runGit(['rev-parse', 'HEAD'], { cwd: resolvedRoot, timeout: 5000 }),
                    ).trim();
                    if (postHead !== targetSha) {
                      throw new Error(`Post-merge HEAD mismatch: expected ${targetSha}, got ${postHead}`);
                    }

                    newPkg = await verifyUpdatedDir(resolvedRoot, {
                      beforeImportCheck: (pkg) => assertMatchesPinnedMeta(pkg, pinnedMeta, 'git-post-merge'),
                    });

                    if (typeof opts._onAfterGitVerifyBeforeState === 'function') {
                      await opts._onAfterGitVerifyBeforeState({ resolvedRoot, preMergeSha, targetSha, newPkg });
                    }
                    writeUpdateState({ pendingRestartVersion: newPkg.version }, home);
                  } catch (mergeOrPostErr) {
                    let afterHead = '';
                    if (mergeAttempted) {
                      try {
                        afterHead = String(await runGit(['rev-parse', 'HEAD'], { cwd: resolvedRoot, timeout: 5000 })).trim();
                      } catch { /* ignore */ }
                    }
                    if (afterHead && afterHead !== preMergeSha) {
                      let rollbackOk = false;
                      let rollbackErrMsg = '';
                      try {
                        const statusOut = String(await runGit(['status', '--porcelain'], { cwd: resolvedRoot, timeout: 5000 }) || '');
                        if (statusOut.trim().length > 0) {
                          throw new Error('Worktree or index has uncommitted changes, refusing git reset --hard');
                        }
                        const nowBranch = String(await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: resolvedRoot, timeout: 5000 })).trim();
                        if (nowBranch !== branch) {
                          throw new Error(`Branch changed externally (${branch} -> ${nowBranch}), refusing rollback`);
                        }
                        const nowHead = String(await runGit(['rev-parse', 'HEAD'], { cwd: resolvedRoot, timeout: 5000 })).trim();
                        if (nowHead !== targetSha || nowHead !== afterHead) {
                          throw new Error(`HEAD changed externally (${targetSha} -> ${nowHead}), refusing git reset --hard`);
                        }
                        await runGit(['update-ref', `refs/heads/${branch}`, preMergeSha, targetSha], { cwd: resolvedRoot, timeout: 5000 });
                        const refHead = String(await runGit(['rev-parse', 'HEAD'], { cwd: resolvedRoot, timeout: 5000 })).trim();
                        if (refHead !== preMergeSha) {
                          throw new Error(`CAS update-ref verification failed (${preMergeSha} vs ${refHead})`);
                        }
                        await runGit(['reset', '--hard', preMergeSha], { cwd: resolvedRoot, timeout: 15000 });
                        inspectCache.delete(resolvedRoot);
                        rollbackOk = true;
                      } catch (rbErr) {
                        rollbackErrMsg = rbErr?.message || String(rbErr);
                      }
                      if (rollbackOk) {
                        const err = new Error(`更新合并后校验或状态写入失败（已回滚至原提交）：${mergeOrPostErr?.message || String(mergeOrPostErr)}`);
                        err.status = mergeOrPostErr?.status || 500;
                        err.code = 'GIT_POST_MERGE_ROLLED_BACK';
                        throw err;
                      }
                      const err = new Error(`更新合并后校验失败且不能安全自动回滚，请检查仓库并手动处理（原提交 ${preMergeSha}）：${rollbackErrMsg}`);
                      err.status = 500;
                      err.code = 'ROLLBACK_REQUIRED';
                      throw err;
                    }
                    throw mergeOrPostErr;
                  }

                  logAudit('update-applied', { method: 'git-ff', fromVersion, toVersion: newPkg.version, commitSha: targetSha }, home);
                  result = {
                    ok: true,
                    applied: true,
                    method: 'git-ff',
                    fromVersion,
                    toVersion: newPkg.version,
                    needsRestart: true,
                    message: `已更新至 v${newPkg.version}（git fast-forward），重启 DeepSeek Harness 后生效。`,
                  };
                }
              } catch (err) {
                result = {
                  ok: false,
                  status: err?.status || 500,
                  code: err?.code || 'GIT_PULL_FAILED',
                  error: err?.message || String(err),
                };
              } finally {
                if (worktreeAdded && stagedDir) {
                  try {
                    await runGit(['worktree', 'remove', '--force', stagedDir], { cwd: resolvedRoot, timeout: 10000 });
                  } catch {
                    try { await runGit(['worktree', 'prune'], { cwd: resolvedRoot, timeout: 5000 }); } catch { /* ignore */ }
                  }
                }
                if (tmpStageParent) {
                  try { fs.rmSync(tmpStageParent, { recursive: true, force: true }); } catch { /* ignore */ }
                }
              }
            }
          } else {
            // Tarball / copy install path (immutable commit SHA required unless allowBranchTarballForTest === true)
            const siblingDir = `${resolvedRoot}.stage-${opId}`;
            const backupDir = `${resolvedRoot}.bak-${opId}`;
            const journalPath = getPromoteJournalPath(resolvedRoot, sharedRoot);
            try {
              if (!SHA1_HEX_RE.test(pinnedMeta.sha || '') && opts.allowBranchTarballForTest !== true) {
                const err = new Error('缺少固定提交 SHA，已拒绝非固定引用更新包。');
                err.status = 409;
                err.code = 'COMMIT_PIN_REQUIRED';
                throw err;
              }
              const pinnedSha = SHA1_HEX_RE.test(pinnedMeta.sha || '') ? pinnedMeta.sha : '';
              const refPart = pinnedSha
                ? encodeURIComponent(pinnedSha)
                : `refs/heads/${encodeURIComponent(branch)}`;
              const tarUrl = `https://codeload.github.com/${cleanSlug}/tar.gz/${refPart}`;

              const res = await safeFetch(tarUrl, {
                fetchImpl,
                timeoutMs: 30000,
                pinnedRepoSha: pinnedSha ? { repoSlug: cleanSlug, sha: pinnedSha, kind: 'tarball' } : null,
              });
              if (!res?.ok) {
                throw new Error(`下载更新包失败（HTTP ${res?.status ?? 'error'}）`);
              }
              const gzBuf = await downloadBounded(res, MAX_TARBALL_BYTES);
              const tarBuf = zlib.gunzipSync(gzBuf, { maxOutputLength: MAX_EXPANDED_BYTES });
              const parsedTar = parseTarArchive(tarBuf);
              writeValidatedTarToDir(parsedTar, siblingDir);

              let abortReason = '';
              const newPkg = await verifyUpdatedDir(siblingDir, {
                beforeImportCheck: (pkg) => {
                  assertMatchesPinnedMeta(pkg, pinnedMeta, 'tarball');
                  if (!isNewerVersion(pkg.version, installedVersion)) {
                    abortReason = 'up-to-date';
                    const err = new Error('up-to-date');
                    err.code = '__NOOP_UP_TO_DATE';
                    throw err;
                  }
                  const candCompat = evaluateCompatibility(
                    { dshTarget: pkg.dshTarget, dshCliTarget: pkg.dshCliTarget },
                    hostTargets,
                    localPkg.dshTarget,
                  );
                  if (candCompat.compatibilityStatus !== 'compatible') {
                    const err = new Error(candCompat.compatibilityNote);
                    err.status = 409;
                    err.code = candCompat.compatibilityStatus === 'unknown' ? 'UNKNOWN_TARGET' : 'INCOMPATIBLE_TARGET';
                    throw err;
                  }
                },
              }).catch((err) => {
                if (err?.code === '__NOOP_UP_TO_DATE' && abortReason === 'up-to-date') {
                  return null;
                }
                throw err;
              });

              if (!newPkg) {
                result = {
                  ok: true,
                  applied: false,
                  reason: 'up-to-date',
                  message: '当前已是最新版本',
                };
              } else {
                let movedOld = false;
                let promotedNew = false;
                try {
                  atomicWrite(journalPath, JSON.stringify({
                    phase: 'swapping',
                    resolvedRoot,
                    backupDir,
                    siblingDir,
                    fromVersion,
                    toVersion: newPkg.version,
                    opId,
                  }, null, 2) + '\n', 0o600);

                  fs.renameSync(resolvedRoot, backupDir);
                  fsyncDirBestEffort(path.dirname(resolvedRoot));
                  movedOld = true;
                  if (typeof opts._onBeforePromote === 'function') {
                    await opts._onBeforePromote({ siblingDir, backupDir, resolvedRoot });
                  }
                  fs.renameSync(siblingDir, resolvedRoot);
                  fsyncDirBestEffort(path.dirname(resolvedRoot));
                  promotedNew = true;
                  if (typeof opts._onAfterPromoteBeforeState === 'function') {
                    await opts._onAfterPromoteBeforeState({ siblingDir, backupDir, resolvedRoot });
                  }
                  writeUpdateState({ pendingRestartVersion: newPkg.version }, home);
                } catch (promoteErr) {
                  let rollbackOk = true;
                  let rollbackError = '';
                  try {
                    if (promotedNew && fs.existsSync(resolvedRoot)) {
                      const failedDir = `${resolvedRoot}.failed-${opId}`;
                      fs.renameSync(resolvedRoot, failedDir);
                      fsyncDirBestEffort(path.dirname(resolvedRoot));
                      try { fs.rmSync(failedDir, { recursive: true, force: true }); } catch { /* ignore */ }
                    }
                    if (movedOld && fs.existsSync(backupDir) && !fs.existsSync(resolvedRoot)) {
                      fs.renameSync(backupDir, resolvedRoot);
                      fsyncDirBestEffort(path.dirname(resolvedRoot));
                    }
                  } catch (rbErr) {
                    rollbackOk = false;
                    rollbackError = rbErr?.message || String(rbErr);
                  }
                  if (!rollbackOk) {
                    try {
                      atomicWrite(journalPath, JSON.stringify({
                        phase: 'recovery-required',
                        resolvedRoot,
                        backupDir,
                        siblingDir,
                        fromVersion,
                        toVersion: newPkg.version,
                        opId,
                        error: rollbackError,
                      }, null, 2) + '\n', 0o600);
                    } catch { /* ignore */ }
                    const err = new Error(`更新切换失败且回滚失败，备份保留于 ${backupDir}：${rollbackError}`);
                    err.status = 500;
                    err.code = 'PROMOTE_FAILED_RECOVERY_REQUIRED';
                    throw err;
                  }
                  try { fs.rmSync(journalPath, { force: true }); } catch { /* ignore */ }
                  const err = new Error(`更新失败（已自动回滚至原版本）：${promoteErr?.message || String(promoteErr)}`);
                  err.status = 500;
                  err.code = 'PROMOTE_FAILED';
                  throw err;
                }

                try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch { /* ignore */ }
                try { fs.rmSync(journalPath, { force: true }); } catch { /* ignore */ }
                fsyncDirBestEffort(path.dirname(resolvedRoot));

                logAudit('update-applied', { method: 'tarball', fromVersion, toVersion: newPkg.version, commitSha: pinnedSha }, home);
                result = {
                  ok: true,
                  applied: true,
                  method: 'tarball',
                  fromVersion,
                  toVersion: newPkg.version,
                  needsRestart: true,
                  message: `已更新至 v${newPkg.version}（tarball），重启 DeepSeek Harness 后生效。`,
                };
              }
            } catch (err) {
              result = {
                ok: false,
                status: err?.status || 500,
                code: err?.code || 'TARBALL_UPDATE_FAILED',
                error: err?.message || String(err),
              };
            } finally {
              try { fs.rmSync(siblingDir, { recursive: true, force: true }); } catch { /* ignore */ }
            }
          }
        }
      }
    }
  } finally {
    updateInFlight = false;
    activeOpId = '';
    releaseApplyLock(lockDir, opId);
  }

  return {
    ...result,
    update: await getUpdateSnapshot(home, snapshotOpts),
  };
}

export async function startBackgroundUpdate(home, opts = {}) {
  const resolvedRoot = path.resolve(opts.repoRoot || REPO_ROOT);
  const sharedRoot = opts.sharedStateRoot || DEFAULT_SHARED_STATE_ROOT;
  const lockRoot = opts.lockRoot || sharedRoot;
  const lockDir = getApplyLockDir(resolvedRoot, lockRoot);

  if (updateInFlight) {
    return {
      ok: false,
      status: 409,
      code: 'UPDATE_IN_FLIGHT',
      error: '更新正在进行中，请稍候。',
      update: await getUpdateSnapshot(home, opts),
    };
  }
  if (isOsLockHeld(`${lockDir}.sqlite`)) {
    return {
      ok: false,
      status: 409,
      code: 'UPDATE_IN_FLIGHT',
      error: '另一个更新进程正在执行，请稍候。',
      update: await getUpdateSnapshot(home, opts),
    };
  }

  const localPkg = readLocalPackage(resolvedRoot);
  const opId = randomUUID();
  const record = {
    opId,
    status: 'running',
    method: '',
    fromVersion: localPkg.version || opts.currentVersion || '',
    toVersion: '',
    applied: false,
    needsRestart: false,
    reason: '',
    code: '',
    error: '',
    message: '',
    startedAt: new Date().toISOString(),
    finishedAt: '',
  };
  updateOps.set(opId, record);
  if (updateOps.size > 20) {
    const oldestKey = updateOps.keys().next().value;
    if (oldestKey && oldestKey !== opId) updateOps.delete(oldestKey);
  }

  updateInFlight = true;
  activeOpId = opId;

  let initialSnapshot;
  try {
    initialSnapshot = await getUpdateSnapshot(home, opts);
  } catch (err) {
    updateInFlight = false;
    activeOpId = '';
    updateOps.delete(opId);
    throw err;
  }

  const runner = typeof opts._runUpdate === 'function'
    ? opts._runUpdate({ ...opts, home, _opId: opId })
    : applyUpdate({ ...opts, home, _opId: opId, _bgOwned: true });

  const promise = Promise.resolve(runner)
    .then((res) => {
      const status = res?.ok
        ? (res.applied ? 'succeeded' : 'noop')
        : ((res?.status >= 400 && res?.status < 500) ? 'refused' : 'failed');
      record.finishedAt = new Date().toISOString();
      record.status = status;
      record.method = res?.method || '';
      record.fromVersion = res?.fromVersion || record.fromVersion || '';
      record.toVersion = res?.toVersion || '';
      record.applied = Boolean(res?.applied);
      record.needsRestart = Boolean(res?.needsRestart);
      record.reason = res?.reason || '';
      record.code = res?.code || '';
      record.error = res?.error || '';
      record.message = res?.message || '';
      lastOpSummary = { ...record };
      return res;
    })
    .catch((err) => {
      record.finishedAt = new Date().toISOString();
      record.status = 'failed';
      record.code = err?.code || 'UPDATE_ERROR';
      record.error = err?.message || String(err);
      lastOpSummary = { ...record };
    })
    .finally(() => {
      if (activeOpId === opId) {
        updateInFlight = false;
        activeOpId = '';
      }
    });

  // Attach non-fatal catch to avoid unhandledRejection
  promise.catch(() => {});

  return {
    ok: true,
    started: true,
    opId,
    update: initialSnapshot,
  };
}

export function startUpdateScheduler({
  home,
  initialDelayMs = 20_000,
  tickMs = 30 * 60 * 1000,
  ...checkOpts
} = {}) {
  if (process.env.DSH_PURGE_TANK_NO_UPDATE_CHECK === '1') {
    return () => {};
  }

  const runAutoCheck = () => {
    checkForUpdates({ home, mode: 'auto', force: false, ...checkOpts }).catch(() => {});
  };

  const initialTimer = setTimeout(runAutoCheck, initialDelayMs);
  initialTimer.unref?.();

  const intervalTimer = setInterval(runAutoCheck, tickMs);
  intervalTimer.unref?.();

  return () => {
    clearTimeout(initialTimer);
    clearInterval(intervalTimer);
  };
}
