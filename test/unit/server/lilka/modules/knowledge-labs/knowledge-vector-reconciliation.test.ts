import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { KnowledgeReconciliationService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-reconciliation.service';
import { KnowledgeVectorStoreService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service';
import { SqliteVecExtensionService } from '@/server/shared/database/sqlite-vec.service';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
});

const logger = { info: () => {}, warn: () => {}, error: () => {} } as never;

async function setup(configModel: string) {
  const ds = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
  databases.push(ds);
  // Minimal tables the reconciliation touches.
  await ds.query(
    'CREATE TABLE knowledge_ingestion_job_entity (id TEXT PRIMARY KEY, sourceId TEXT, sourceVersionId TEXT, status TEXT, stage TEXT, leaseOwner TEXT, leaseExpiresAt TEXT, errorMessage TEXT)',
  );
  await ds.query('CREATE TABLE knowledge_source_version_entity (id TEXT PRIMARY KEY, status TEXT, errorMessage TEXT)');
  await ds.query('CREATE TABLE knowledge_source_entity (id TEXT PRIMARY KEY, status TEXT, publishedVersionId TEXT, syncEnabled INTEGER DEFAULT 0)');
  await ds.query('CREATE TABLE knowledge_chunk_entity (id TEXT PRIMARY KEY, sourceId TEXT, sourceVersionId TEXT, labId TEXT)');
  await ds.query("INSERT INTO knowledge_source_entity VALUES ('s1','ready','v1',0), ('s2','pending',NULL,0)");
  const vec = new SqliteVecExtensionService(ds, logger);
  await vec.ensureLoaded();
  const store = new KnowledgeVectorStoreService(ds, vec, logger);
  await store.ensureConfigured({ dimension: 3, model: configModel });
  await ds.query("INSERT INTO knowledge_chunk_entity VALUES ('c1','s1','v1','lab-1')");
  await store.upsert('c1' as never, [1, 0, 0]);
  return { ds, store };
}

it('clears the vector store and marks published sources stale when the embedding model changed', async () => {
  const { ds, store } = await setup('old-model');
  const embeddings = { model: 'new-model' } as never;
  const service = new KnowledgeReconciliationService(ds, store, embeddings, logger);
  await service.onModuleInit();

  // The published source is stale; the pending one is untouched.
  const rows = (await ds.query('SELECT id, status FROM knowledge_source_entity ORDER BY id')) as Array<{ id: string; status: string }>;
  expect(rows).toEqual([
    { id: 's1', status: 'stale' },
    { id: 's2', status: 'pending' },
  ]);
  // Vectors were cleared.
  const count = (await ds.query('SELECT COUNT(*) AS c FROM knowledge_chunk_vec')) as Array<{ c: number }>;
  expect(Number(count[0].c)).toBe(0);
  // Config model updated.
  expect(await store.getConfig()).toEqual({ dimension: 3, model: 'new-model' });
});

it('is a no-op when the embedding model is unchanged', async () => {
  const { ds, store } = await setup('same-model');
  const service = new KnowledgeReconciliationService(ds, store, { model: 'same-model' } as never, logger);
  await service.onModuleInit();
  const rows = (await ds.query("SELECT status FROM knowledge_source_entity WHERE id = 's1'")) as Array<{ status: string }>;
  expect(rows[0].status).toBe('ready');
  const count = (await ds.query('SELECT COUNT(*) AS c FROM knowledge_chunk_vec')) as Array<{ c: number }>;
  expect(Number(count[0].c)).toBe(1);
});
