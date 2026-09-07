import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  KnowledgeLabProjectOwnershipMigrationSeed,
  KNOWLEDGE_LAB_PROJECT_FK_MIGRATION,
} from '@/server/lilka/knowledge-labs/outbound/seed/knowledge-lab-project-ownership-migration.seed';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) await db.destroy();
});
async function legacy() {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('PRAGMA foreign_keys=ON');
  await db.query('CREATE TABLE project_entity(id text PRIMARY KEY)');
  await db.query('CREATE TABLE knowledge_lab_entity(id text PRIMARY KEY, projectId text NOT NULL, name text NOT NULL)');
  await db.query('CREATE UNIQUE INDEX lab_name ON knowledge_lab_entity(projectId,name)');
  await db.query('CREATE TABLE source(id text PRIMARY KEY, labId text REFERENCES knowledge_lab_entity(id) ON DELETE CASCADE)');
  await db.query("INSERT INTO project_entity VALUES('a'),('b')");
  await db.query("INSERT INTO knowledge_lab_entity VALUES('la','a','A'),('lb','b','B')");
  await db.query("INSERT INTO source VALUES('sa','la'),('sb','lb')");
  return db;
}

it('upgrades populated legacy labs, preserves children and indexes, is idempotent, and cascades only the deleted project', async () => {
  const db = await legacy();
  const migration = new KnowledgeLabProjectOwnershipMigrationSeed(db);
  await migration.onModuleInit();
  await migration.onModuleInit();
  expect(await db.query('SELECT * FROM source ORDER BY id')).toEqual([
    { id: 'sa', labId: 'la' },
    { id: 'sb', labId: 'lb' },
  ]);
  expect(await db.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
  expect((await db.query('PRAGMA foreign_key_list(knowledge_lab_entity)'))[0]).toMatchObject({
    table: 'project_entity',
    from: 'projectId',
    on_delete: 'CASCADE',
  });
  expect(await db.query('SELECT id FROM lilka_schema_migration')).toEqual([{ id: KNOWLEDGE_LAB_PROJECT_FK_MIGRATION }]);
  await expect(db.query("INSERT INTO knowledge_lab_entity VALUES('missing','unknown','X')")).rejects.toThrow('FOREIGN KEY');
  await expect(db.query("INSERT INTO knowledge_lab_entity VALUES('duplicate','a','A')")).rejects.toThrow('UNIQUE');
  await db.query("DELETE FROM project_entity WHERE id='a'");
  expect(await db.query('SELECT id FROM knowledge_lab_entity')).toEqual([{ id: 'lb' }]);
  expect(await db.query('SELECT id FROM source')).toEqual([{ id: 'sb' }]);
});

it('refuses orphan ownership without dropping data or recording success', async () => {
  const db = await legacy();
  await db.query("INSERT INTO knowledge_lab_entity VALUES('orphan','missing','Orphan')");
  await expect(new KnowledgeLabProjectOwnershipMigrationSeed(db).onModuleInit()).rejects.toThrow('1 lab(s)');
  expect((await db.query('SELECT * FROM knowledge_lab_entity')).length).toBe(3);
  expect((await db.query('SELECT * FROM source')).length).toBe(2);
  expect(await db.query('SELECT * FROM lilka_schema_migration')).toEqual([]);
  expect(await db.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
});

it('records an already constrained fresh schema without rebuilding or changing valid labs', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE project_entity(id text PRIMARY KEY)');
  await db.query('CREATE TABLE knowledge_lab_entity(id text PRIMARY KEY, projectId text NOT NULL REFERENCES project_entity(id) ON DELETE CASCADE)');
  await db.query("INSERT INTO project_entity VALUES('project')");
  await db.query("INSERT INTO knowledge_lab_entity VALUES('lab','project')");
  const schema = await db.query("SELECT sql FROM sqlite_master WHERE name='knowledge_lab_entity'");
  await new KnowledgeLabProjectOwnershipMigrationSeed(db).onModuleInit();
  expect(await db.query("SELECT sql FROM sqlite_master WHERE name='knowledge_lab_entity'")).toEqual(schema);
  expect(await db.query('SELECT * FROM knowledge_lab_entity')).toEqual([{ id: 'lab', projectId: 'project' }]);
  await expect(db.query("INSERT INTO knowledge_lab_entity VALUES('orphan','missing')")).rejects.toThrow('FOREIGN KEY');
});
