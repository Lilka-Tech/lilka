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

      // Guard row is written exactly once across repeated runs.
      expect(await dataSource.query('SELECT COUNT(*) AS count FROM lilka_schema_migration')).toEqual([{ count: 1 }]);
    } finally {
      await dataSource.destroy();
    }
  });

  it('does not add a second migration guard row when the migration was already applied (SEC-07)', async () => {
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
