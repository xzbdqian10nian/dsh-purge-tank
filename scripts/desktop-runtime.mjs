import fs from 'node:fs';
import path from 'node:path';

export const APP = '/Applications/DeepSeek Harness.app';
export const SUPPORTED = '0.2.2-rc.5';
export function desktopRuntime() {
  const contents = path.join(APP, 'Contents');
  const plist = fs.readFileSync(path.join(contents, 'Info.plist'), 'utf8');
  const version = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1];
  if (version !== SUPPORTED) throw Error(`Unsupported Desktop version: ${version ?? '?'}; validate and update the compatibility target first`);
  const app = path.join(contents, 'Resources/app.asar/dsh');
  const runtime = path.join(contents, 'Resources/runtime');
  const primary = path.join(runtime, 'primary-runtime');
  return {
    app, primary, version,
    executable: path.join(contents, 'MacOS/DeepSeek Harness'),
    node: path.join(primary, 'dependencies/node/bin/node'),
    pnpm: path.join(primary, 'dependencies/pnpm/bin/pnpm.mjs'),
    host: path.join(app, 'node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js'),
    bin: path.join(runtime, 'bin'),
  };
}
