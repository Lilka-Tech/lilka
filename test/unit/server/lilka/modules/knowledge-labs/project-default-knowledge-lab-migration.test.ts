import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { DEFAULT_KNOWLEDGE_LAB_NAME } from '@/server/lilka/knowledge-labs/domain/services/ensure-project-default-knowledge-lab.service';
import {
  DEFAULT_KNOWLEDGE_LAB_MIGRATION_ID,
  ProjectDefaultKnowledgeLabMigrationSeed,
} from '@/server/lilka/knowledge-labs/outbound/seed/project-default-knowledge-lab-migration.seed';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) await db.destroy();
});

async function legacy() {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE project_entity(id text PRIMARY KEY)');
  await db.query(
    `CREATE TABLE knowledge_lab_entity(
       id text PRIMARY KEY, name text NOT NULL, description text, projectId text NOT NULL,
       tags text NOT NULL DEFAULT '[]', status text NOT NULL DEFAULT 'active',
       createdAt text NOT NULL DEFAULT (CURRENT_TIMESTAMP), updatedAt text NOT NULL DEFAULT (CURRENT_TIMESTAMP)
     )`,
  );
  await db.query("INSERT INTO project_entity VALUES('p1'),('p2')");
  // p1 already has a normal lab; p2 has none.
  await db.query("INSERT INTO knowledge_lab_entity(id,name,projectId) VALUES('l1','Docs','p1')");
  return db;
}

it('adds the columns and backfills exactly one default lab per project, idempotently', async () => {
  const db = await legacy();
  const seed = new ProjectDefaultKnowledgeLabMigrationSeed(db);
  await seed.onModuleInit();
  await seed.onModuleInit(); // idempotent

  const columns = (await db.query('PRAGMA table_info("knowledge_lab_entity")')) as Array<{ name: string }>;
  const names = new Set(columns.map((c) => c.name));
  expect(names.has('isDefault')).toBe(true);
  expect(names.has('autoIngestConversations')).toBe(true);

  const defaults = (await db.query(
    'SELECT projectId, name, autoIngestConversations FROM knowledge_lab_entity WHERE isDefault = 1 ORDER BY projectId',
  )) as Array<{
    projectId: string;
    name: string;
    autoIngestConversations: number;
  }>;
  expect(defaults.length).toBe(2);
  expect(defaults.map((d) => d.projectId)).toEqual(['p1', 'p2']);
  for (const d of defaults) {
    expect(d.name).toBe(DEFAULT_KNOWLEDGE_LAB_NAME);
    expect(d.autoIngestConversations).toBe(0);
  }

  // The pre-existing non-default lab is untouched.
  const nonDefault = (await db.query('SELECT id FROM knowledge_lab_entity WHERE isDefault = 0 ORDER BY id')) as Array<{ id: string }>;
  expect(nonDefault).toEqual([{ id: 'l1' }]);

  expect(await db.query('SELECT id FROM lilka_schema_migration')).toEqual([{ id: DEFAULT_KNOWLEDGE_LAB_MIGRATION_ID }]);
});

it('avoids colliding with a user lab that already uses the reserved default name', async () => {
  const db = await legacy();
  await db.query("INSERT INTO knowledge_lab_entity(id,name,projectId) VALUES('l2',?,'p2')", [DEFAULT_KNOWLEDGE_LAB_NAME]);
  await new ProjectDefaultKnowledgeLabMigrationSeed(db).onModuleInit();

  const p2Default = (await db.query('SELECT name FROM knowledge_lab_entity WHERE projectId = ? AND isDefault = 1', ['p2'])) as Array<{ name: string }>;
  expect(p2Default.length).toBe(1);
  expect(p2Default[0].name).not.toBe(DEFAULT_KNOWLEDGE_LAB_NAME);
  expect(p2Default[0].name.startsWith(DEFAULT_KNOWLEDGE_LAB_NAME)).toBe(true);
});
