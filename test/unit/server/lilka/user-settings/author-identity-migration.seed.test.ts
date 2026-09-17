import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AuthorIdentityMigrationSeed } from '@/server/lilka/user-settings/outbound/seed/author-identity-migration.seed';

describe('AuthorIdentityMigrationSeed', () => {
  let dataSource: DataSource | undefined;
  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('adds local authorship columns idempotently and preserves rows', async () => {
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
    await dataSource.query('CREATE TABLE "user_settings_entity" (id varchar PRIMARY KEY NOT NULL, activeAccountId varchar)');
    await dataSource.query(`INSERT INTO "user_settings_entity" (id, activeAccountId) VALUES ('local-1', NULL)`);

    const seed = new AuthorIdentityMigrationSeed(dataSource);
    await seed.run();
    await seed.run(); // idempotent

    const columns = (await dataSource.query('PRAGMA table_info("user_settings_entity")')) as Array<{ name: string }>;
    const names = columns.map((column) => column.name);
    expect(names).toContain('localDisplayName');
    expect(names).toContain('activeAccountName');
    expect((await dataSource.query(`SELECT id FROM "user_settings_entity" WHERE id='local-1'`)).length).toBe(1);

    const applied = (await dataSource.query(`SELECT id FROM lilka_schema_migration`)) as Array<{ id: string }>;
    expect(applied).toHaveLength(1);
  });
});
