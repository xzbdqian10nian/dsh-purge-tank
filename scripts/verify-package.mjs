import { fileURLToPath, pathToFileURL } from 'node:url';
import { SUPPORTED } from './desktop-runtime.mjs';
import {
  PACKAGE_NAME,
  verifyPackageEntryImport,
  verifyPackageManifestAndAssets,
} from '../lib/package-contract.mjs';

export const REPO = fileURLToPath(new URL('../', import.meta.url));
export const NAME = PACKAGE_NAME;

export async function verifyPackage(dir = REPO, { allowRootSymlink = false } = {}) {
  const { pkg, entryFile, packageRoot } = await verifyPackageManifestAndAssets(dir, {
    expectedDshTarget: SUPPORTED,
    allowRootSymlink,
  });

  await verifyPackageEntryImport(entryFile, packageRoot, pkg);
  return pkg;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const targetDir = process.argv[2];
  const pkg = await verifyPackage(targetDir, { allowRootSymlink: Boolean(targetDir) });
  console.log(`${pkg.name}@${pkg.version}: bundle + client verified`);
}
