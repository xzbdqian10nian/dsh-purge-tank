import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 兼容的 DeepSeek Harness Desktop 版本（Windows / macOS 共用同一 SemVer 判定）。 */
export const SUPPORTED = '0.3.0-rc.4';
/** macOS 默认 .app 安装位置；Windows / Linux 由 resolveDesktopApp() 发现。 */
export const APP = process.env.DSH_DESKTOP_APP || '/Applications/DeepSeek Harness.app';

/**
 * Electron resources 目录布局（Windows / Linux / macOS 的差异只在安装根目录）：
 *   <root>/Resources/app.asar/dsh                         macOS .app/Contents/Resources
 *   <root>/resources/app.asar/dsh                         Windows / Linux 安装目录
 *   <root>/resources/runtime/primary-runtime/dependencies ...
 *
 * resolveDesktopApp() 依次尝试显式 DSH_DESKTOP_APP、当前平台常见位置与 PATH。
 * 返回 { root, resources, executable, platform }；找不到时返回 null。
 */
export function resolveDesktopApp({ appPath, platform = process.platform, env = process.env, homeDir = os.homedir() } = {}) {
  const candidates = [];
  const add = (p) => {
    if (typeof p === 'string' && p.trim()) candidates.push(path.resolve(p));
  };
  add(appPath);
  add(env.DSH_DESKTOP_APP);

  if (platform === 'darwin') {
    add('/Applications/DeepSeek Harness.app');
    if (homeDir) add(path.join(homeDir, 'Applications', 'DeepSeek Harness.app'));
  } else if (platform === 'win32') {
    const roots = [];
    if (env.LOCALAPPDATA) roots.push(path.join(env.LOCALAPPDATA, 'Programs'));
    if (env.ProgramFiles) roots.push(env.ProgramFiles);
    if (env['ProgramFiles(x86)']) roots.push(env['ProgramFiles(x86)']);
    if (env.APPDATA) roots.push(path.join(env.APPDATA, 'Programs'));
    for (const root of roots) {
      add(path.join(root, 'DeepSeek Harness'));
      add(path.join(root, 'deepseek-harness'));
      add(path.join(root, 'DeepSeek Harness', 'resources'));
    }
    if (homeDir) add(path.join(homeDir, 'AppData', 'Local', 'Programs', 'DeepSeek Harness'));
  } else {
    // Linux 与其它 POSIX 环境：tar/AppImage 解包目录或 /opt 安装。
    add('/opt/DeepSeek Harness');
    add('/opt/deepseek-harness');
    add(path.join(homeDir || '/opt', 'DeepSeek Harness'));
    add(path.join(homeDir || '/opt', '.local', 'share', 'DeepSeek Harness'));
  }

  for (const raw of candidates) {
    if (!fs.existsSync(raw)) continue;
    const isMacBundle = platform === 'darwin' && raw.toLowerCase().endsWith('.app');
    const root = isMacBundle ? raw : raw;
    const contents = isMacBundle ? path.join(root, 'Contents') : root;
    const resources = fs.existsSync(path.join(contents, 'Resources'))
      ? path.join(contents, 'Resources')
      : path.join(contents, 'resources');
    if (!fs.existsSync(path.join(resources, 'app.asar'))) continue;
    const exeName = platform === 'win32' ? 'DeepSeek Harness.exe' : (platform === 'darwin' ? 'DeepSeek Harness' : 'deepseek-harness');
    const executable = platform === 'darwin'
      ? path.join(contents, 'MacOS', 'DeepSeek Harness')
      : (platform === 'win32'
          ? path.join(root, exeName)
          : path.join(root, exeName));
    return { root, resources, executable, platform };
  }
  return null;
}

/**
 * 读取桌面端运行时版本，跨平台：
 *  - macOS：优先 Info.plist 的 CFBundleShortVersionString（electron-builder 产物）；
 *  - Windows / Linux：读 resources/runtime/desktop-runtime.json 或 resources/runtime/runtime.json
 *    的 version/desktopVersion；再回退 resources/app.asar.unpacked/dsh/package.json。
 * 找不到时返回 ''。
 */
export function readDesktopVersion({ appPath, platform = process.platform, infoPlistPath, env = process.env } = {}) {
  const tryReadVersion = (file, extract) => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const v = extract(data);
      if (typeof v === 'string' && v.trim()) return v.trim();
    } catch { /* next */ }
    return '';
  };
  const app = resolveDesktopApp({ appPath, platform, env });
  const roots = [];
  if (app?.resources) roots.push(app.resources);
  if (infoPlistPath && platform === 'darwin') roots.push(path.join(path.dirname(infoPlistPath), 'Resources'));

  // macOS Electron bundle: Info.plist is always authoritative.
  if (platform === 'darwin' || infoPlistPath) {
    const plist = infoPlistPath || (app ? path.join(path.dirname(app.resources), 'Info.plist') : '');
    if (plist) {
      try {
        const raw = fs.readFileSync(plist, 'utf8');
        const m = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(raw);
        if (m?.[1]?.trim()) return m[1].trim();
      } catch { /* try other roots */ }
    }
  }

  for (const res of roots) {
    for (const candidate of [
      path.join(res, 'runtime', 'desktop-runtime.json'),
      path.join(res, 'runtime', 'runtime.json'),
      path.join(res, 'desktop-runtime.json'),
      path.join(res, 'app.asar.unpacked', 'dsh', 'desktop-runtime.json'),
    ]) {
      const v = tryReadVersion(candidate, (d) => d?.release?.version || d?.desktopVersion || d?.version);
      if (v) return v;
    }
    const pkgVersion = tryReadVersion(path.join(res, 'app.asar.unpacked', 'dsh', 'package.json'), (d) => d?.version);
    if (pkgVersion) return pkgVersion;
  }
  return '';
}

export function desktopRuntime(options = {}) {
  const platform = options.platform || process.platform;
  const app = resolveDesktopApp({ ...options, platform });
  if (!app) {
    throw Error(`DeepSeek Harness Desktop not found. Set DSH_DESKTOP_APP to the installation root (${platform}).`);
  }
  const version = readDesktopVersion({ ...options, platform, appPath: app.root });
  if (version !== SUPPORTED) {
    throw Error(`Unsupported Desktop version: ${version || '?'}; expected ${SUPPORTED}. Install an updated release or validate compatibility first.`);
  }
  const contentsResources = app.resources;
  const exe = app.executable;
  const nodeBin = platform === 'win32' ? 'node.exe' : 'node';
  const primary = path.join(app.resources, 'runtime', 'primary-runtime');
  const runtimeRoot = path.join(app.resources, 'runtime');
  for (const candidate of [
    primary,
    path.join(app.resources, 'primary-runtime'),
  ]) {
    if (!fs.existsSync(candidate)) continue;
    const nodeCandidates = [
      // Desktop runtime directory may expose runtime/bin/node(.exe) first (Windows) or
      // dependencies/node/bin/node(.exe) (macOS/Linux); pick the first existing file so
      // packagers on any platform get a runnable path.
      path.join(runtimeRoot, 'bin', nodeBin),
      path.join(candidate, 'dependencies', 'node', 'bin', nodeBin),
      path.join(candidate, 'dependencies', 'node', 'bin', 'node'),
    ];
    const resolvedNode = nodeCandidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || nodeCandidates[0];
    const pnpmCandidates = [
      path.join(candidate, 'dependencies', 'pnpm', 'bin', 'pnpm.mjs'),
      path.join(candidate, 'dependencies', 'pnpm', 'bin', 'pnpm.cjs'),
      path.join(runtimeRoot, 'dependencies', 'pnpm', 'bin', 'pnpm.cjs'),
    ];
    const resolvedPnpm = pnpmCandidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || pnpmCandidates[0];
    return {
      app: path.join(app.resources, 'app.asar', 'dsh'),
      primary: candidate,
      version,
      executable: exe,
      node: resolvedNode,
      pnpm: resolvedPnpm,
      host: path.join(app.resources, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'index.js'),
      bin: path.join(runtimeRoot, 'bin'),
      platform,
    };
  }
  throw Error(`DeepSeek Harness Desktop runtime directory is incomplete under ${contentsResources}`);
}
