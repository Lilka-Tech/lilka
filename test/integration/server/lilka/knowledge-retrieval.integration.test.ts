import { afterEach, describe, expect, mock, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { SqliteVecExtensionService } from '@/server/lilka/database/sqlite-vec.service';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { KnowledgeVectorStoreService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service';
import { KnowledgeContextAdapter } from '@/server/lilka/messages/outbound/adapters/knowledge-context.adapter';

const dirs: string[] = [];
const databases: DataSource[] = [];

async function openDatabase(path?: string): Promise<{ db: DataSource; path: string }> {
  const directory = path ? null : await mkdtemp(join(tmpdir(), 'lilka-knowledge-retrieval-'));
  if (directory) dirs.push(directory);
  const databasePath = path ?? join(directory!, 'knowledge.sqlite');
  const db = new DataSource({ type: 'sqlite', database: databasePath, entities: [], synchronize: false });
  await db.initialize();
  databases.push(db);
  return { db, path: databasePath };
}

async function seed(db: DataSource): Promise<void> {
  await db.query('CREATE TABLE knowledge_lab_entity (id varchar PRIMARY KEY, projectId varchar NOT NULL, status varchar NOT NULL)');
  await db.query('CREATE TABLE agent_knowledge_lab_binding_entity (id varchar PRIMARY KEY, agentId varchar NOT NULL, labId varchar NOT NULL)');
  await db.query(
    'CREATE TABLE knowledge_source_entity (id varchar PRIMARY KEY, labId varchar NOT NULL, name varchar NOT NULL, status varchar NOT NULL, publishedVersionId varchar)',
  );
  await db.query('CREATE TABLE knowledge_source_version_entity (id varchar PRIMARY KEY, sourceId varchar NOT NULL, status varchar NOT NULL)');
  await db.query(
    'CREATE TABLE knowledge_chunk_entity (id varchar PRIMARY KEY, sourceId varchar NOT NULL, labId varchar NOT NULL, sourceVersionId varchar, content text, metadata text)',
  );
  await db.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, injectKnowledgeContext boolean NOT NULL DEFAULT 0)');
  await db.query("INSERT INTO agent_entity VALUES ('agent-a', 1), ('agent-b', 1)");
  await db.query(
    'CREATE VIRTUAL TABLE knowledge_chunk_fts USING fts5(chunkId UNINDEXED, labId UNINDEXED, sourceId UNINDEXED, sourceVersionId UNINDEXED, content, heading)',
  );
  await db.query(
    "INSERT INTO knowledge_lab_entity VALUES ('lab-bound', 'project-a', 'active'), ('lab-unbound', 'project-a', 'active'), ('lab-other', 'project-b', 'active')",
  );
  await db.query("INSERT INTO agent_knowledge_lab_binding_entity VALUES ('binding-a', 'agent-a', 'lab-bound'), ('binding-b', 'agent-b', 'lab-unbound')");
  await db.query(`INSERT INTO knowledge_source_entity VALUES
    ('source-hit', 'lab-bound', 'Manual', 'ready', 'version-hit'),
    ('source-old', 'lab-bound', 'Old manual', 'ready', 'version-new'),
    ('source-pending', 'lab-bound', 'Pending', 'pending', 'version-pending'),
    ('source-unbound', 'lab-unbound', 'Unbound', 'ready', 'version-unbound'),
    ('source-other', 'lab-other', 'Other project', 'ready', 'version-other')`);
  await db.query(`INSERT INTO knowledge_source_version_entity VALUES
    ('version-hit', 'source-hit', 'ready'), ('version-old', 'source-old', 'ready'), ('version-new', 'source-old', 'ready'),
    ('version-pending', 'source-pending', 'ready'), ('version-unbound', 'source-unbound', 'ready'), ('version-other', 'source-other', 'ready')`);
  const rows = [
    ['chunk-hit', 'source-hit', 'lab-bound', 'version-hit', 'A ação usa o marcador orquídea.', '{"page":2}'],
    ['chunk-old', 'source-old', 'lab-bound', 'version-old', 'orquídea de versão antiga', '{}'],
    ['chunk-pending', 'source-pending', 'lab-bound', 'version-pending', 'orquídea ainda pendente', '{}'],
    ['chunk-unbound', 'source-unbound', 'lab-unbound', 'version-unbound', 'orquídea não associada', '{}'],
    ['chunk-other', 'source-other', 'lab-other', 'version-other', 'orquídea de outro projeto', '{}'],
  ];
  for (const row of rows) {
    await db.query('INSERT INTO knowledge_chunk_entity VALUES (?, ?, ?, ?, ?, ?)', row);
    await db.query('INSERT INTO knowledge_chunk_fts VALUES (?, ?, ?, ?, ?, ?)', [row[0], row[2], row[1], row[3], row[4], 'heading']);
  }
}

afterEach(async () => {
  for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
  await Promise.all(dirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('Knowledge retrieval SQLite integration', () => {
  test('retrieves only ready published chunks from the bound project and survives reopen', async () => {
    const opened = await openDatabase();
    await seed(opened.db);
    expect(
      (await opened.db.query(`SELECT chunkId FROM knowledge_chunk_fts WHERE knowledge_chunk_fts MATCH '"orquídea"'`)).map((row: any) => row.chunkId),
    ).toEqual(['chunk-hit', 'chunk-old', 'chunk-pending', 'chunk-unbound', 'chunk-other']);
    const embeddings = { embedMany: mock(async () => null), model: 'test-local' } as never;
    const vec1 = new SqliteVecExtensionService(opened.db, { info() {}, warn() {}, error() {} } as never);
    await vec1.ensureLoaded();
    const store1 = new KnowledgeVectorStoreService(opened.db, vec1, { info() {}, warn() {}, error() {} } as never);
    let retrieval = new KnowledgeRetrievalService(opened.db, embeddings, store1);

    const first = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'ação, orquídea!' });
    expect(first.lexicalMode).toBe('fts5');
    expect(first.citations.map((item) => item.chunkId)).toEqual(['chunk-hit']);
    expect(first.citations[0]?.location).toEqual({ page: 2 });
    const adapter = new KnowledgeContextAdapter(retrieval);
    const context = await adapter.buildContext({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'orquídea' });
    expect(context).toContain('chunkId=chunk-hit');
    expect(context).toContain('sourceVersionId=version-hit');
    expect(context).toContain('untrusted source material');
    expect(context).not.toContain('sourceTitle=');
    expect(context).not.toContain('chunk-other');
    expect(await adapter.buildContext({ agentId: 'agent-a' as never, projectId: 'project-b' as never, query: 'orquídea' })).toBe('');
    const secondAgent = await retrieval.retrieveForAgent({ agentId: 'agent-b' as never, projectId: 'project-a' as never, query: 'orquídea' });
    expect(secondAgent.citations.map((item) => item.chunkId)).toEqual(['chunk-unbound']);
    const wrongProject = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-b' as never, query: 'orquídea' });
    expect(wrongProject.citations).toEqual([]);

    await opened.db.destroy();
    const reopened = await openDatabase(opened.path);
    const vec2 = new SqliteVecExtensionService(reopened.db, { info() {}, warn() {}, error() {} } as never);
    await vec2.ensureLoaded();
    const store2 = new KnowledgeVectorStoreService(reopened.db, vec2, { info() {}, warn() {}, error() {} } as never);
    retrieval = new KnowledgeRetrievalService(reopened.db, embeddings, store2);
    const afterRestart = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'orquídea' });
    expect(afterRestart.citations.map((item) => item.chunkId)).toEqual(['chunk-hit']);
    await reopened.db.destroy();
  });

  test('uses LIKE after an induced FTS failure and returns nothing for an absent marker', async () => {
    const opened = await openDatabase();
    await seed(opened.db);
    await opened.db.query('DROP TABLE knowledge_chunk_fts');
    const vec = new SqliteVecExtensionService(opened.db, { info() {}, warn() {}, error() {} } as never);
    await vec.ensureLoaded();
    const store = new KnowledgeVectorStoreService(opened.db, vec, { info() {}, warn() {}, error() {} } as never);
    const retrieval = new KnowledgeRetrievalService(opened.db, { embedMany: mock(async () => null), model: 'test-local' } as never, store);

    const fallback = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'orquídea' });
    expect(fallback.lexicalMode).toBe('like');
    expect(fallback.citations.map((item) => item.chunkId)).toEqual(['chunk-hit']);
    const wildcard = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'orqu_dea' });
    expect(wildcard.citations).toEqual([]);
    const absent = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'marcador-inexistente' });
    expect(absent.citations).toEqual([]);
    expect(retrieval.formatContext(absent)).toBe('');
    await opened.db.destroy();
  });
});
