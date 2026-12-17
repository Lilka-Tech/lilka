import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';

it('reads the catalog from the local checkout in development instead of the remote branch', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-local-catalog-'));
  const previous = {
    data: process.env.LILKA_DATA_DIR,
    url: process.env.LILKA_MARKETPLACE_CATALOG_URL,
    local: process.env.LILKA_MARKETPLACE_LOCAL_ROOT,
  };
  process.env.LILKA_DATA_DIR = join(root, 'data');
  delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
  process.env.LILKA_MARKETPLACE_LOCAL_ROOT = join(root, 'marketplace');
  try {
    await mkdir(join(root, 'marketplace', 'catalog'), { recursive: true });
    await writeFile(join(root, 'marketplace', 'catalog', 'index.json'), await readFile('test/fixtures/marketplace/catalog-v2-index.json', 'utf8'));
    const service = new MarketplaceCatalogService(
      { warn() {} } as never,
      {
        verifyCatalog: async () => {
          throw new Error('the local checkout must not be verified as a remote catalog');
        },
      } as never,
      {} as never,
      {} as never,
    );

    const entries = await service.browse({ query: '', limit: 200 });

    expect(entries.length).toBeGreaterThan(0);
  } finally {
    if (previous.data === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous.data;
    if (previous.url === undefined) delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
    else process.env.LILKA_MARKETPLACE_CATALOG_URL = previous.url;
    if (previous.local === undefined) delete process.env.LILKA_MARKETPLACE_LOCAL_ROOT;
    else process.env.LILKA_MARKETPLACE_LOCAL_ROOT = previous.local;
    await rm(root, { recursive: true, force: true });
  }
});

it('reads local catalog entries with in-repo refs and downloads packages from disk', async () => {
  const previous = {
    url: process.env.LILKA_MARKETPLACE_CATALOG_URL,
    local: process.env.LILKA_MARKETPLACE_LOCAL_ROOT,
  };
  delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
  process.env.LILKA_MARKETPLACE_LOCAL_ROOT = join(process.cwd(), 'src', 'assets', 'marketplace');
  try {
    const service = new MarketplaceCatalogService(
      { warn() {} } as never,
      {
        verifyCatalog: async () => {
          throw new Error('local checkout must not verify remote signatures');
        },
      } as never,
      {} as never,
      {} as never,
    );

    const entries = await service.browse({ query: '', limit: 200 });
    const contentLine = entries.find((entry) => entry.id === 'content-pipeline');
    expect(contentLine).toBeDefined();
    expect(contentLine?.type).toBe('line');
    expect(contentLine?.name).toBe('Content Pipeline Line');

    const downloaded = await service.download({ id: 'content-pipeline', version: '1.0.0' });
    expect(downloaded.entry.type).toBe('line');
    expect(downloaded.packageJson.type).toBe('line');
    expect((downloaded.packageJson.line as { name?: string } | undefined)?.name).toBe('Content Pipeline Line');
  } finally {
    if (previous.url === undefined) delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
    else process.env.LILKA_MARKETPLACE_CATALOG_URL = previous.url;
    if (previous.local === undefined) delete process.env.LILKA_MARKETPLACE_LOCAL_ROOT;
    else process.env.LILKA_MARKETPLACE_LOCAL_ROOT = previous.local;
  }
});

it('falls back to the bundled official catalog and verifies package digests when remote metadata fails in production', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'lilka-bundled-catalog-'));
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    data: process.env.LILKA_DATA_DIR,
    url: process.env.LILKA_MARKETPLACE_CATALOG_URL,
    local: process.env.LILKA_MARKETPLACE_LOCAL_ROOT,
    bundled: process.env.LILKA_MARKETPLACE_BUNDLED_ROOT,
    fetch: globalThis.fetch,
  };
  process.env.NODE_ENV = 'production';
  process.env.LILKA_DATA_DIR = dataDir;
  delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
  delete process.env.LILKA_MARKETPLACE_LOCAL_ROOT;
  process.env.LILKA_MARKETPLACE_BUNDLED_ROOT = join(process.cwd(), 'src', 'assets', 'marketplace');
  globalThis.fetch = (async () => new Response('', { status: 429 })) as unknown as typeof fetch;

  try {
    const warnings: string[] = [];
    const service = new MarketplaceCatalogService(
      { warn: (message: string) => warnings.push(message) } as never,
      { verifyCatalog: async () => 1 } as never,
      {} as never,
      {} as never,
    );

    const entries = await service.browse({ query: '', limit: 200 });
    expect(entries.length).toBeGreaterThanOrEqual(19);
    expect(warnings.some((line) => line.includes('bundled official catalog'))).toBe(true);

    const downloaded = await service.download({ id: 'general-assistant', version: '1.0.0' });
    expect(downloaded.entry.id).toBe('general-assistant');
    expect(downloaded.packageJson.type).toBe('agent');
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.data === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous.data;
    if (previous.url === undefined) delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
    else process.env.LILKA_MARKETPLACE_CATALOG_URL = previous.url;
    if (previous.local === undefined) delete process.env.LILKA_MARKETPLACE_LOCAL_ROOT;
    else process.env.LILKA_MARKETPLACE_LOCAL_ROOT = previous.local;
    if (previous.bundled === undefined) delete process.env.LILKA_MARKETPLACE_BUNDLED_ROOT;
    else process.env.LILKA_MARKETPLACE_BUNDLED_ROOT = previous.bundled;
    await rm(dataDir, { recursive: true, force: true });
  }
});
