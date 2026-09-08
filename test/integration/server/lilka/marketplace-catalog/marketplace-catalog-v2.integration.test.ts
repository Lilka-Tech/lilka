import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/application/marketplace-catalog.service';
import { MarketplaceCatalogModule } from '@/server/lilka/marketplace-catalog/marketplace-catalog.module';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { LilkaMarketplaceMetadataVerifier } from '@/server/lilka/skills/outbound/adapters/catalog/lilka-marketplace-metadata.verifier';
import { GlobalModule } from '@/server/shared/modules/global.module';

const entitiesPath = path.join(__dirname, '../../../../../src/**/*.entity{.ts,.js}');
const fixturePath = path.join(__dirname, '../../../../fixtures/marketplace/catalog-v2-index.json');

const oldCatalogUrl = process.env.LILKA_MARKETPLACE_CATALOG_URL;
const oldDataDir = process.env.LILKA_DATA_DIR;
let dataDir: string;
let stallCatalog = false;
let app: any;
let catalog: MarketplaceCatalogService;
let server: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'lilka-catalog-integration-'));
  process.env.LILKA_DATA_DIR = dataDir;
  const body = await readFile(fixturePath, 'utf8');
  server = Bun.serve({
    port: 0,
    idleTimeout: 30,
    async fetch(request) {
      if (stallCatalog)
        await new Promise<void>((resolve) => {
          if (request.signal.aborted) resolve();
          else request.signal.addEventListener('abort', () => resolve(), { once: true });
        });
      return new Response(body, { headers: { 'content-type': 'application/json', etag: '"fixture"' } });
    },
  });
  process.env.LILKA_MARKETPLACE_CATALOG_URL = `http://127.0.0.1:${server.port}/catalog/index.json`;

  const moduleRef = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: true,
      }),
      GlobalModule,
      LoggerModule.forRoot(),
      MarketplaceCatalogModule,
    ],
  })
    // This local catalog integration must not wait for external model discovery.
    .overrideProvider(ProvidersSeed)
    .useValue({})
    .overrideProvider(LilkaMarketplaceMetadataVerifier)
    .useValue({ verifyCatalog: async () => 1 })
    .compile();
  app = moduleRef.createNestApplication(new FastifyAdapter());
  await app.init();
  catalog = app.get(MarketplaceCatalogService);
});

afterAll(async () => {
  try {
    await app?.close();
  } finally {
    server?.stop(true);
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
    if (oldCatalogUrl === undefined) delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
    else process.env.LILKA_MARKETPLACE_CATALOG_URL = oldCatalogUrl;
    if (oldDataDir === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = oldDataDir;
  }
});

describe('Marketplace catalog v2 integration', () => {
  it('browses decentralized v2 entries', async () => {
    const entries = await catalog.browse({ query: '', limit: 50 });
    expect(entries.some((entry) => 'source' in entry && entry.id === 'general-assistant')).toBe(true);
    const persisted = JSON.parse(await readFile(path.join(dataDir, 'marketplace-cache/index.json'), 'utf8'));
    expect(persisted.entries).toEqual(entries);
  });

  it('resolves v2 monorepo package metadata', async () => {
    const entries = await catalog.browse({ query: 'General Assistant', limit: 5 });
    const entry = entries.find((candidate) => candidate.id === 'general-assistant');
    expect(entry).toBeDefined();
    if (!entry || !('source' in entry)) throw new Error('Expected v2 catalog entry');
    expect(entry.source.owner).toBe('Lilka-Tech');
    expect(entry.source.repo).toBe('lilka-marketplace');
    expect(entry.source.path).toContain('packages/free/agents/general-assistant');
  });
  it('bounds a stalled catalog request and falls back to the last validated cache', async () => {
    const expected = await catalog.browse({ query: '', limit: 50 });
    stallCatalog = true;
    const started = performance.now();
    try {
      const entries = await catalog.browse({ query: '', limit: 50 });
      expect(entries).toEqual(expected);
      expect(performance.now() - started).toBeGreaterThanOrEqual(14_000);
      expect(performance.now() - started).toBeLessThan(22_000);
    } finally {
      stallCatalog = false;
    }
  }, 25_000);
});
