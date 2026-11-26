import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SUPPORTED } from './desktop-runtime.mjs';

export const REPO = fileURLToPath(new URL('../', import.meta.url));
export const NAME = 'dsh-purge-tank';

export async function verifyPackage(dir = REPO) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.equal(pkg.name, NAME);
  assert.equal(pkg.dshTarget, SUPPORTED);
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.equal(pkg.exports?.['.'], './lib/plugin.mjs');

  for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    assert.deepEqual(pkg[key] ?? {}, {}, `Unexpected ${key}`);
  }
  for (const lifecycle of ['preinstall', 'install', 'postinstall', 'prepare']) {
    assert.equal(pkg.scripts?.[lifecycle], undefined, `Unexpected ${lifecycle} lifecycle`);
  }

  const patch = fs.readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /^\s+enabled: false$/m);

  if (pkg.dsh?.client) {
    assert.equal(pkg.dsh.client.platform, 'web');
    const clientRel = pkg.exports?.['./client'];
    assert.ok(clientRel, 'dsh.client declared without exports["./client"]');
    const clientFile = path.join(dir, clientRel);
    assert.ok(fs.existsSync(clientFile), `Missing client entry: ${clientRel}`);
    const clientSrc = fs.readFileSync(clientFile, 'utf8');
    assert.ok(clientSrc.includes('window.__ModuleLoader__.load'), 'client.js missing window.__ModuleLoader__.load');
    assert.ok(
      clientSrc.includes(`id: '${NAME}'`) || clientSrc.includes(`id: "${NAME}"`),
      'client.js module id must match package name',
    );
    execFileSync(process.execPath, ['--check', clientFile], { stdio: 'pipe' });
  }

  for (const lang of ['zh', 'en']) {
    const locFile = path.join(dir, 'locale', `${lang}.json`);
    assert.ok(fs.existsSync(locFile), `Missing locale/${lang}.json`);
    const loc = JSON.parse(fs.readFileSync(locFile, 'utf8'));
    assert.ok(loc?.meta?.title && loc?.meta?.description, `locale/${lang}.json missing meta.title/description`);
  }

  const iconFile = path.join(dir, 'icon.svg');
  assert.ok(fs.existsSync(iconFile), 'Missing icon.svg');
  const iconSvg = fs.readFileSync(iconFile, 'utf8');
  assert.ok(iconSvg.includes('<svg') && Buffer.byteLength(iconSvg, 'utf8') <= 256 * 1024, 'Invalid icon.svg');

  const entry = await import(pathToFileURL(path.join(dir, pkg.exports['.'])));
  assert.equal(entry.name, NAME);
  assert.deepEqual(entry.inject, ['systemPrompt']);
  assert.equal(typeof entry.apply, 'function');
  return pkg;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pkg = await verifyPackage(process.argv[2]);
  console.log(`${pkg.name}@${pkg.version}: bundle + client verified`);
}
