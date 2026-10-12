import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { LocalSecretCacheMigrationSeed } from '@/server/lilka/secrets/outbound/seed/local-secret-cache-migration.seed';

// Spec anchor: SEC-07 — o cache local é criado de forma idempotente (migração guardada) para
// armazenar ciphertext. A migração pode rodar múltiplas vezes sem duplicar/alterar o schema.

describe('LocalSecretCacheMigrationSeed', () => {
  it('creates the local secret cache table and re-runs idempotently (SEC-07)', async () => {
    const dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    try {
      const seed = new LocalSecretCacheMigrationSeed(dataSource);

      await seed.run();
      await seed.run(); // second run must be a no-op

      const tables = (await dataSource.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'lilka_local_secret_cache'`)) as Array<{
        name: string;
      }>;
      expect(tables.map((table) => table.name)).toContain('lilka_local_secret_cache');

      const columns = (await dataSource.query(`PRAGMA table_info('lilka_local_secret_cache')`)) as Array<{ name: string }>;
      expect(columns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['id', 'projectId', 'secretId', 'ciphertext', 'version', 'cachedAt', 'updatedAt']),
      );

      const vaultTables = (await dataSource.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'lilka_local_secret_vault'`)) as Array<{
        name: string;
      }>;
      expect(vaultTables.map((table) => table.name)).toContain('lilka_local_secret_vault');

      const vaultColumns = (await dataSource.query(`PRAGMA table_info('lilka_local_secret_vault')`)) as Array<{ name: string }>;
      expect(vaultColumns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['id', 'cacheKey', 'name', 'createdAt', 'updatedAt']),
      );

      // One guard row per schema migration; repeated runs must not add more.
      expect(await dataSource.query('SELECT COUNT(*) AS count FROM lilka_schema_migration')).toEqual([{ count: 2 }]);
    } finally {
      await dataSource.destroy();
    }
  });

  it('does not add duplicate vault migration guard rows on re-run (SEC-07)', async () => {
    const dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    try {
      const seed = new LocalSecretCacheMigrationSeed(dataSource);
      await seed.run();
      await seed.run();
      await seed.run();

      const guards = (await dataSource.query(`SELECT id FROM lilka_schema_migration WHERE id = '202610080001-local-secret-vault'`)) as Array<{ id: string }>;
      expect(guards).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });

  it('does not add a second migration guard row when the cache migration was already applied (SEC-07)', async () => {
    const dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    try {
      const seed = new LocalSecretCacheMigrationSeed(dataSource);
      await seed.run();
      await seed.run();
      await seed.run();

      const guards = (await dataSource.query(`SELECT id FROM lilka_schema_migration WHERE id = '202609180001-local-secret-cache'`)) as Array<{ id: string }>;
      expect(guards).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });
});
