import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { PluginEntity } from '@/server/lilka/plugins/domain/entities/plugin.entity';
import { PluginComponentEntity } from '@/server/lilka/plugins/domain/entities/plugin-component.entity';
import { PluginVersionEntity } from '@/server/lilka/plugins/domain/entities/plugin-version.entity';
import { NativePluginStorageService } from '@/server/lilka/plugins/outbound/native-plugin-storage.service';
import { createTestApp, modules } from '../setup';

let app: any;
let root: string;
let source: string;
let storageRoot: string;
const oldStorage = process.env.LILKA_PLUGIN_STORAGE_PATH;
let catalog: MarketplaceCatalogService;
let entry: any;
let cleanupCount = 0;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'lilka-market-plugin-integrity-'));
  source = join(root, 'source');
  storageRoot = join(root, 'storage');
  process.env.LILKA_PLUGIN_STORAGE_PATH = storageRoot;
  await mkdir(join(source, '.codex-plugin'), { recursive: true });
  await writeFile(join(source, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'integrity-fixture', version: '1.0.0', description: 'Inert fixture' }));
  await writeFile(join(source, 'README.md'), 'Inert integrity fixture');
  ({ app } = await createTestApp([modules.plugins]));
  const plugins = app.get(NativePluginService);
  catalog = new MarketplaceCatalogService({ warn() {} } as any, {} as any, plugins, {
    checkout: async () => ({
      root: source,
      cleanup: async () => {
        cleanupCount++;
      },
    }),
  } as any);
  // Catalog authentication is independently covered; exercise the real import/storage/SQLite boundary with a reviewed catalog descriptor.
  entry = {
    id: 'integrity-fixture',
    name: 'Integrity fixture',
    description: 'Inert fixture',
    type: 'plugin',
    source: { kind: 'github', owner: 'fixture', repo: 'fixture', ref: 'a'.repeat(40), path: '', format: 'codex' },
    version: '1.0.0',
    digest: 'sha256:' + '0'.repeat(64),
    downloads: 0,
    tags: [],
    publishedAt: '2026-09-06T00:00:00Z',
  };
  (catalog as any).loadCatalog = async () => [entry];
});

afterAll(async () => {
  await app?.close();
  if (oldStorage === undefined) delete process.env.LILKA_PLUGIN_STORAGE_PATH;
  else process.env.LILKA_PLUGIN_STORAGE_PATH = oldStorage;
  if (root) await rm(root, { recursive: true, force: true });
});

async function counts() {
  const db = app.get(DataSource) as DataSource;
  return Promise.all([PluginEntity, PluginVersionEntity, PluginComponentEntity].map((type) => db.getRepository(type).count()));
}

describe('Marketplace plugin integrity before persistence', () => {
  it('rejects a mismatched digest without creating plugin rows or durable content', async () => {
    const before = await counts();
    await expect(catalog.installGitPlugin({ id: entry.id, version: entry.version, scope: 'personal' })).rejects.toThrow(/digest mismatch/);
    expect(await counts()).toEqual(before);
    expect(await readdir(join(storageRoot, 'objects')).catch(() => [])).toEqual([]);
    expect(await readdir(join(storageRoot, '.staging')).catch(() => [])).toEqual([]);
    expect(cleanupCount).toBe(1);
  });

  it('rejects a catalog version mismatch before persistence even when the digest matches', async () => {
    entry.digest = 'sha256:' + (await (app.get(NativePluginStorageService) as NativePluginStorageService).digest(source));
    entry.version = '2.0.0';
    const before = await counts();
    await expect(catalog.installGitPlugin({ id: entry.id, version: entry.version, scope: 'personal' })).rejects.toThrow(/identity mismatch/);
    expect(await counts()).toEqual(before);
  });

  it('imports a matching package as review-required and retains identity on reapply', async () => {
    entry.version = '1.0.0';
    entry.digest = 'sha256:' + (await (app.get(NativePluginStorageService) as NativePluginStorageService).digest(source));
    const imported = await catalog.installGitPlugin({ id: entry.id, version: entry.version, scope: 'personal' });
    expect(imported.status).toBe('review-required');
    expect('sha256:' + imported.digest).toBe(entry.digest);
    const before = await counts();
    const repeated = await catalog.installGitPlugin({ id: entry.id, version: entry.version, scope: 'personal' });
    expect(repeated.id).toBe(imported.id);
    expect(await counts()).toEqual(before);
  });

  it('preserves an installed plugin and its durable objects when an update has the wrong digest', async () => {
    const plugins = app.get(NativePluginService) as NativePluginService;
    const db = app.get(DataSource) as DataSource;
    const installed = await db.getRepository(PluginEntity).findOneByOrFail({ name: 'integrity-fixture' });
    await plugins.setTrust(installed.id, true);
    const before = await db.getRepository(PluginEntity).findOneByOrFail({ id: installed.id });
    const beforeCounts = await counts();
    const objects = (await readdir(join(storageRoot, 'objects'), { recursive: true })).sort();
    await writeFile(
      join(source, '.codex-plugin/plugin.json'),
      JSON.stringify({ name: 'integrity-fixture', version: '2.0.0', description: 'Must not replace installed metadata' }),
    );
    entry.version = '2.0.0';
    await expect(catalog.installGitPlugin({ id: entry.id, version: entry.version, scope: 'personal' })).rejects.toThrow(/digest mismatch/);
    expect(await db.getRepository(PluginEntity).findOneByOrFail({ id: installed.id })).toEqual(before);
    expect(await counts()).toEqual(beforeCounts);
    expect((await readdir(join(storageRoot, 'objects'), { recursive: true })).sort()).toEqual(objects);
    expect(await readdir(join(storageRoot, '.staging'))).toEqual([]);
  });
});
