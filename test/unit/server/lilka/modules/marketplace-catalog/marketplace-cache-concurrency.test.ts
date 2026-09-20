import { expect, it } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';

it('coalesces concurrent browse refreshes and atomically persists one cache without temporary-file races', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-cache-race-'));
  const oldData = process.env.LILKA_DATA_DIR,
    oldUrl = process.env.LILKA_MARKETPLACE_CATALOG_URL;
  let requests = 0,
    verified = 0;
  const warnings: unknown[] = [];
  const body = await readFile('test/fixtures/marketplace/catalog-v2-index.json', 'utf8');
  const server = Bun.serve({
    port: 0,
    async fetch() {
      requests++;
      await Bun.sleep(20);
      return new Response(body);
    },
  });
  process.env.LILKA_DATA_DIR = root;
  process.env.LILKA_MARKETPLACE_CATALOG_URL = `http://127.0.0.1:${server.port}/catalog/index.json`;
  try {
    const service = new MarketplaceCatalogService(
      { warn: (message: unknown) => warnings.push(message) } as never,
      {
        verifyCatalog: async () => {
          verified++;
          return 1;
        },
      } as never,
      {} as never,
      {} as never,
    );
    const results = await Promise.all(Array.from({ length: 20 }, () => service.browse({ query: '' })));
    expect(results.every((result) => JSON.stringify(result) === JSON.stringify(results[0]))).toBe(true);
    expect(requests).toBe(1);
    expect(verified).toBe(1);
    expect(warnings).toEqual([]);
    const cache = JSON.parse(await readFile(join(root, 'marketplace-cache/index.json'), 'utf8'));
    expect(cache.metadataVersion).toBe(1);
    expect(await readdir(join(root, 'marketplace-cache'))).toEqual(['index.json']);
    await service.browse({ query: '' });
    expect(requests).toBe(2);
  } finally {
    server.stop(true);
    if (oldData === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = oldData;
    if (oldUrl === undefined) delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
    else process.env.LILKA_MARKETPLACE_CATALOG_URL = oldUrl;
    await rm(root, { recursive: true, force: true });
  }
});
