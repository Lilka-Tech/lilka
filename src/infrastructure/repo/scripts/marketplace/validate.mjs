import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { verifyPayload } from './catalog-contract.mjs';
import { CATALOG_ROOT, MARKETPLACE_ROOT, PACKAGES_ROOT } from './config.mjs';
import { readRegistry } from './entry-registry.mjs';

const registry = await readRegistry();
for (const entry of registry.index) await verifyPayload(entry);

const forbidden = /(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/;
for (const directory of [`${CATALOG_ROOT}`, `${MARKETPLACE_ROOT}/policies`, `${MARKETPLACE_ROOT}/schemas`]) {
  for (const name of await readdir(directory, { recursive: true })) {
    const target = join(directory, name);
    const info = await lstat(target);
    if (info.isSymbolicLink()) throw new Error(`Symlink forbidden: ${target}`);
    if (info.isFile() && forbidden.test(await readFile(target, 'utf8'))) throw new Error(`Potential secret: ${target}`);
  }
}

for (const name of await readdir(join(PACKAGES_ROOT), { recursive: true })) {
  const target = join(PACKAGES_ROOT, name);
  if ((await lstat(target)).isSymbolicLink()) throw new Error(`Symlink forbidden: ${target}`);
}

const inRepo = registry.index.filter((entry) => entry.source.ref === 'in-repo').length;
console.log(`Validated ${registry.index.length} marketplace references (${inRepo} in-repository)`);
