import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { MarketplaceCatalogService } from '@/server/lilka/marketplace-catalog/domain/marketplace-catalog.service';
import { MarketplaceCatalogModule } from '@/server/lilka/marketplace-catalog/marketplace-catalog.module';
import { LilkaMarketplaceMetadataVerifier } from '@/server/lilka/skills/outbound/adapters/catalog/lilka-marketplace-metadata.verifier';
import { GlobalModule } from '@/server/shared/modules/global.module';

const entitiesPath = path.join(__dirname, '../../../../../src/**/*.entity{.ts,.js}');
const fixturePath = path.join(__dirname, '../../../../fixtures/marketplace/catalog-v2-index.json');

let app: any;
let catalog: MarketplaceCatalogService;
let server: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  const body = await readFile(fixturePath, 'utf8');
  server = Bun.serve({
    port: 0,
    fetch() {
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
    .overrideProvider(LilkaMarketplaceMetadataVerifier)
    .useValue({ verifyCatalog: async () => 1 })
    .compile();
  app = moduleRef.createNestApplication();
  await app.init();
  catalog = app.get(MarketplaceCatalogService);
});

afterAll(async () => {
  delete process.env.LILKA_MARKETPLACE_CATALOG_URL;
  await app.close();
  server.stop();
});

describe('Marketplace catalog v2 integration', () => {
  it('browses decentralized v2 entries', async () => {
    const entries = await catalog.browse({ query: '', limit: 50 });
    expect(entries.some((entry) => 'source' in entry && entry.id === 'general-assistant')).toBe(true);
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
});
