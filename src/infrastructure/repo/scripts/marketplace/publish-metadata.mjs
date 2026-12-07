import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { verifyPayload } from './catalog-contract.mjs';
import { CATALOG_NAMES, CATALOG_ROOT, IMMUTABLE_REF, IN_REPO_REF, isCatalogRepository, METADATA_ROOT } from './config.mjs';
import { compileEntries, entryPath, readRegistry } from './entry-registry.mjs';

const privatePem = process.env.LILKA_MARKETPLACE_ED25519_PRIVATE_KEY;
if (!privatePem) throw new Error('LILKA_MARKETPLACE_ED25519_PRIVATE_KEY is required');
const key = createPrivateKey(privatePem);
const publicJwk = createPublicKey(key).export({ format: 'jwk' });
const publicationCommit = process.env.CATALOG_HEAD_SHA ?? process.env.GITHUB_SHA;
if (!IMMUTABLE_REF.test(publicationCommit ?? '')) throw new Error('CATALOG_HEAD_SHA or GITHUB_SHA must be a full commit SHA');

const root = process.cwd();
const previousSnapshot = JSON.parse(await readFile(join(root, METADATA_ROOT, 'snapshot.json'), 'utf8'));
const publicationVersion = Math.max(Number(previousSnapshot.signed.version) + 1, Number(process.env.GITHUB_RUN_NUMBER ?? 1));
if (!Number.isSafeInteger(publicationVersion) || publicationVersion < 1) throw new Error('Invalid publication version');

const pinnedRoot = JSON.parse(await readFile(join(root, METADATA_ROOT, 'root.json'), 'utf8'));
const existingKey = Object.values(pinnedRoot.signed.keys ?? {})[0];
if (!existingKey || existingKey.x !== publicJwk.x || existingKey.kty !== publicJwk.kty || existingKey.crv !== publicJwk.crv)
  throw new Error('Signing key differs from the published trusted root; use a reviewed key rotation');
const registry = await readRegistry(root);
const frozenEntries = [];
for (const entry of registry.index) {
  if (!isCatalogRepository(entry.source) || entry.source.ref !== IN_REPO_REF) continue;
  await verifyPayload(entry);
  entry.source.ref = publicationCommit;
  frozenEntries.push(entry);
}
compileEntries(registry.index);
for (const entry of frozenEntries) {
  await writeFile(join(root, entryPath(entry)), `${JSON.stringify(entry, null, 2)}\n`);
}

const envelope = (signed) => ({
  signed,
  signatures: [{ keyid: 'root-1', algorithm: 'EdDSA', signature: sign(null, Buffer.from(JSON.stringify(signed)), key).toString('base64url') }],
});
const nextRoot = {
  schemaVersion: 1,
  version: Number(pinnedRoot.signed.version ?? 1),
  expiresAt: new Date(Date.now() + 366 * 86_400_000).toISOString(),
  keys: { 'root-1': publicJwk },
  threshold: 1,
};
const catalogs = {};
for (const name of CATALOG_NAMES) {
  const path = join(root, CATALOG_ROOT, `${name}.json`);
  let catalog;
  try {
    catalog = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    catalog = { schemaVersion: 2, version: 0, generatedAt: new Date(0).toISOString(), commit: publicationCommit, entries: [] };
  }
  catalog.entries = registry[name];
  catalog.version = publicationVersion;
  catalog.commit = publicationCommit;
  catalog.generatedAt = new Date().toISOString();
  catalogs[name] = catalog;
  await mkdir(join(root, CATALOG_ROOT), { recursive: true });
  await writeFile(path, `${JSON.stringify(catalog, null, 2)}\n`);
}

const snapshot = {
  schemaVersion: 1,
  version: publicationVersion,
  expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  catalogs: Object.fromEntries(
    Object.entries(catalogs).map(([name, value]) => [
      name,
      {
        sha256: createHash('sha256').update(JSON.stringify(value)).digest('hex'),
        version: value.version,
      },
    ]),
  ),
};
const timestamp = {
  schemaVersion: 1,
  version: snapshot.version,
  expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  snapshotVersion: snapshot.version,
};
await mkdir(join(root, METADATA_ROOT), { recursive: true });
await writeFile(join(root, METADATA_ROOT, 'root.json'), `${JSON.stringify(envelope(nextRoot), null, 2)}\n`);
await writeFile(join(root, METADATA_ROOT, 'snapshot.json'), `${JSON.stringify(envelope(snapshot), null, 2)}\n`);
await writeFile(join(root, METADATA_ROOT, 'timestamp.json'), `${JSON.stringify(envelope(timestamp), null, 2)}\n`);
console.log(
  `Published marketplace metadata version ${publicationVersion} for ${registry.index.length} references (${frozenEntries.length} frozen at ${publicationCommit})`,
);
