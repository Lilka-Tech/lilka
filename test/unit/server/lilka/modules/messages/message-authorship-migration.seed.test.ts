import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { MessageAuthorshipMigrationSeed } from '@/server/lilka/messages/outbound/seed/message-authorship-migration.seed';

describe('MessageAuthorshipMigrationSeed', () => {
  let dataSource: DataSource | undefined;
  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('adds the authorName column idempotently and preserves rows', async () => {
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
    await dataSource.query('CREATE TABLE "message_entity" (id varchar PRIMARY KEY NOT NULL, actorUserId varchar, role varchar)');
    await dataSource.query(`INSERT INTO "message_entity" (id, actorUserId, role) VALUES ('m1', NULL, 'user')`);

    const seed = new MessageAuthorshipMigrationSeed(dataSource);
    await seed.run();
    await seed.run();

    const columns = (await dataSource.query('PRAGMA table_info("message_entity")')) as Array<{ name: string }>;
    expect(columns.map((column) => column.name)).toContain('authorName');
    expect((await dataSource.query(`SELECT id FROM "message_entity" WHERE id='m1'`)).length).toBe(1);
    const applied = (await dataSource.query(`SELECT id FROM lilka_schema_migration`)) as Array<{ id: string }>;
    expect(applied).toHaveLength(1);
  });
});
