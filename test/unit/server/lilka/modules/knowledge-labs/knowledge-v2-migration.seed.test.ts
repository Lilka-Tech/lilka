import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { KnowledgeV2MigrationSeed } from '@/server/lilka/knowledge-labs/outbound/seed/knowledge-v2-migration.seed';

const dirs: string[] = [];

async function database() {
  const dir = await mkdtemp(join(tmpdir(), 'lilka-knowledge-v2-'));
  dirs.push(dir);
  const source = new DataSource({ type: 'sqlite', database: join(dir, 'db.sqlite'), entities: [], synchronize: false });
  await source.initialize();
  await source.query('CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar)');
  await source.query("CREATE TABLE agent_entity (id varchar PRIMARY KEY, knowledgeLabIds text NOT NULL DEFAULT '[]')");
  await source.query('CREATE TABLE knowledge_lab_entity (id varchar PRIMARY KEY, projectId varchar, status varchar)');
  await source.query('CREATE TABLE knowledge_source_entity (id varchar PRIMARY KEY, labId varchar, status varchar, contentHash text)');
  await source.query('CREATE TABLE knowledge_note_entity (id varchar PRIMARY KEY, labId varchar)');
  await source.query('CREATE TABLE knowledge_artifact_entity (id varchar PRIMARY KEY, labId varchar)');
  await source.query('CREATE TABLE knowledge_chunk_entity (id varchar PRIMARY KEY, sourceId varchar, labId varchar, content text, heading text)');
  return source;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('KnowledgeV2MigrationSeed', () => {
  test('deletes only empty projectless labs and installs durable V2 structures', async () => {
    const source = await database();
    await source.query("INSERT INTO knowledge_lab_entity(id, projectId, status) VALUES ('empty', NULL, 'active')");
    const seed = new KnowledgeV2MigrationSeed(source, { info: () => undefined } as never);
    await seed.onModuleInit();
    expect(await source.query('SELECT id FROM knowledge_lab_entity')).toEqual([]);
    expect((await source.query("SELECT name FROM sqlite_master WHERE name = 'knowledge_chunk_fts'")).length).toBe(1);
    expect((await source.query("SELECT name FROM sqlite_master WHERE name = 'agent_knowledge_lab_binding_entity'")).length).toBe(1);
    await source.destroy();
  });

  test('fails closed when a projectless lab contains user content', async () => {
    const source = await database();
    await source.query("INSERT INTO knowledge_lab_entity(id, projectId, status) VALUES ('owned-content', NULL, 'active')");
    await source.query("INSERT INTO knowledge_source_entity(id, labId, status) VALUES ('source', 'owned-content', 'pending')");
    const seed = new KnowledgeV2MigrationSeed(source, { info: () => undefined } as never);
    await expect(seed.onModuleInit()).rejects.toThrow('projectless non-empty');
    expect((await source.query('SELECT id FROM knowledge_lab_entity')).length).toBe(1);
    await source.destroy();
  });
});
