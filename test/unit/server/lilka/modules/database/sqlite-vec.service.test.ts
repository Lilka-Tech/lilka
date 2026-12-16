import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { SqliteVecExtensionService } from '@/server/shared/database/sqlite-vec.service';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) {
    if (db.isInitialized) await db.destroy();
  }
});

const logger = { info: () => {}, warn: () => {}, error: () => {} } as never;

it('loads the sqlite-vec extension into the TypeORM SQLite connection and exposes vec functions', async () => {
  const ds = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
  databases.push(ds);
  const service = new SqliteVecExtensionService(ds, logger);
  await service.ensureLoaded();
  expect(service.isLoaded()).toBe(true);
  const rows = (await ds.query('SELECT vec_version() AS version')) as Array<{ version: string }>;
  expect(typeof rows[0]?.version).toBe('string');
  expect(rows[0].version.length).toBeGreaterThan(0);
  // A vec0 virtual table can be created on the loaded connection.
  await ds.query('CREATE VIRTUAL TABLE probe USING vec0(id TEXT PRIMARY KEY, embedding float[3])');
});

it('is idempotent: repeated ensureLoaded calls do not throw', async () => {
  const ds = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
  databases.push(ds);
  const service = new SqliteVecExtensionService(ds, logger);
  await service.ensureLoaded();
  await service.ensureLoaded();
  expect(service.isLoaded()).toBe(true);
});

it('fails explicitly when the SQLite connection is unavailable', async () => {
  const fakeDs = { options: { type: 'sqlite' }, driver: {} } as unknown as DataSource;
  const service = new SqliteVecExtensionService(fakeDs, logger);
  await expect(service.ensureLoaded()).rejects.toThrow(/SQLite connection is not available/);
  expect(service.isLoaded()).toBe(false);
});

it('loads during onApplicationBootstrap and marks non-sqlite drivers loaded without invoking loadExtension', async () => {
  const ds = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
  databases.push(ds);
  const service = new SqliteVecExtensionService(ds, logger);
  await service.onApplicationBootstrap();
  expect(service.isLoaded()).toBe(true);

  const pgDs = { options: { type: 'postgres' }, driver: {} } as unknown as DataSource;
  const pgService = new SqliteVecExtensionService(pgDs, logger);
  await pgService.ensureLoaded();
  expect(pgService.isLoaded()).toBe(true);
});

it('fails loudly when loadExtension errors or vec_version returns no value', async () => {
  const failingLoadDs = {
    options: { type: 'sqlite' },
    driver: { databaseConnection: { loadExtension: (_p: string, cb: (err: Error | null) => void) => cb(new Error('missing-so')) } },
  } as unknown as DataSource;
  const failingService = new SqliteVecExtensionService(failingLoadDs, logger);
  await expect(failingService.ensureLoaded()).rejects.toThrow(/failed to load the native vector extension.*missing-so/);
  expect(failingService.isLoaded()).toBe(false);

  const emptyVersionDs = {
    options: { type: 'sqlite' },
    driver: { databaseConnection: { loadExtension: (_p: string, cb: (err: Error | null) => void) => cb(null) } },
    query: async () => [],
  } as unknown as DataSource;
  const emptyService = new SqliteVecExtensionService(emptyVersionDs, logger);
  await expect(emptyService.ensureLoaded()).rejects.toThrow(/vec_version\(\) returned no value/);
  expect(emptyService.isLoaded()).toBe(false);
});
