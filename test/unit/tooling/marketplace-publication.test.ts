import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { canonicalDigest } from '../../../src/infrastructure/repo/scripts/marketplace/catalog-contract.mjs';
import { CATALOG_NAMES, CATALOG_ROOT, METADATA_ROOT, PACKAGES_ROOT } from '../../../src/infrastructure/repo/scripts/marketplace/config.mjs';
import { entryPath } from '../../../src/infrastructure/repo/scripts/marketplace/entry-registry.mjs';

const script = resolve(import.meta.dir, '../../../src/infrastructure/repo/scripts/marketplace/publish-metadata.mjs');
const publicationCommit = 'a'.repeat(40);

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'marketplace-sign-'));
  await mkdir(join(directory, CATALOG_ROOT, 'entries'), { recursive: true });
  await mkdir(join(directory, METADATA_ROOT), { recursive: true });
  const official = {
    type: 'agent',
    version: '1.0.0',
    name: 'Official',
    agent: { name: 'Official', systemPrompt: 'Official prompt' },
  };
  await mkdir(join(directory, PACKAGES_ROOT, 'free/agents/official'), { recursive: true });
  await writeFile(join(directory, PACKAGES_ROOT, 'free/agents/official/package.json'), JSON.stringify(official));
  const inRepo = {
    id: 'official',
    name: 'Official',
    type: 'agent',
    version: '1.0.0',
    publishedAt: '2026-12-03T00:00:00.000Z',
    digest: canonicalDigest(official),
    source: {
      kind: 'github',
      owner: 'Lilka-Tech',
      repo: 'lilka',
      ref: 'in-repo',
      path: `${PACKAGES_ROOT}/free/agents/official`,
      format: 'auto',
    },
  };
  const external = {
    ...inRepo,
    id: 'external',
    name: 'External',
    digest: `sha256:${'c'.repeat(64)}`,
    source: { ...inRepo.source, owner: 'author', repo: 'packages', ref: 'b'.repeat(40), path: 'agents/external' },
  };
  await writeFile(join(directory, entryPath(inRepo)), JSON.stringify(inRepo));
  await writeFile(join(directory, entryPath(external)), JSON.stringify(external));
  for (const name of CATALOG_NAMES) {
    await writeFile(join(directory, CATALOG_ROOT, `${name}.json`), JSON.stringify({ schemaVersion: 2, version: 100, entries: [] }));
  }
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const jwk = publicKey.export({ format: 'jwk' });
  await writeFile(join(directory, METADATA_ROOT, 'root.json'), JSON.stringify({ signed: { keys: { 'root-1': jwk } } }));
  await writeFile(join(directory, METADATA_ROOT, 'snapshot.json'), JSON.stringify({ signed: { version: 100 } }));
  return { directory, privateKey, publicKey, jwk };
}

function run(directory: string, privateKey: string, commit = publicationCommit) {
  return spawnSync(process.execPath, [script], {
    cwd: directory,
    env: {
      ...process.env,
      CATALOG_HEAD_SHA: commit,
      GITHUB_RUN_NUMBER: '2',
      LILKA_MARKETPLACE_ED25519_PRIVATE_KEY: privateKey,
    },
    encoding: 'utf8',
  });
}

describe('marketplace signed publication', () => {
  it('freezes official in-repository refs and preserves immutable external publisher refs', async () => {
    const { directory, privateKey, jwk } = await fixture();
    try {
      const result = run(directory, privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
      expect(result.status).toBe(0);
      const snapshot = JSON.parse(await readFile(join(directory, METADATA_ROOT, 'snapshot.json'), 'utf8'));
      expect(snapshot.signed.version).toBe(101);
      const catalog = JSON.parse(await readFile(join(directory, CATALOG_ROOT, 'index.json'), 'utf8'));
      const official = catalog.entries.find((entry: { id: string }) => entry.id === 'official');
      const external = catalog.entries.find((entry: { id: string }) => entry.id === 'external');
      expect(official.source.ref).toBe(publicationCommit);
      expect(external.source.ref).toBe('b'.repeat(40));
      const persisted = JSON.parse(await readFile(join(directory, entryPath(official)), 'utf8'));
      expect(persisted.source.ref).toBe(publicationCommit);
      expect(snapshot.signed.catalogs.index.sha256).toBe(createHash('sha256').update(JSON.stringify(catalog)).digest('hex'));
      for (const name of ['root', 'snapshot', 'timestamp']) {
        const envelope = JSON.parse(await readFile(join(directory, METADATA_ROOT, `${name}.json`), 'utf8'));
        expect(
          verify(
            null,
            Buffer.from(JSON.stringify(envelope.signed)),
            createPublicKey({ key: jwk, format: 'jwk' }),
            Buffer.from(envelope.signatures[0].signature, 'base64url'),
          ),
        ).toBe(true);
        expect(Date.parse(envelope.signed.expiresAt)).toBeGreaterThan(Date.now());
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it('rejects a signing key that differs from the published trusted root', async () => {
    const { directory } = await fixture();
    try {
      const wrong = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const result = run(directory, wrong);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('differs from the published trusted root');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);
});
