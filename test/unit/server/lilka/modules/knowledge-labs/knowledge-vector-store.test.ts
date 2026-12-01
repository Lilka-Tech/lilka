import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { KnowledgeVectorStoreService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service';
import { SqliteVecExtensionService } from '@/server/shared/database/sqlite-vec.service';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) {
    if (db.isInitialized) await db.destroy();
  }
});

const logger = { info: () => {}, warn: () => {}, error: () => {} } as never;

async function makeStore() {
  const ds = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false }).initialize();
  databases.push(ds);
  // Minimal schema the knn join needs.
  await ds.query('CREATE TABLE knowledge_chunk_entity(id TEXT PRIMARY KEY, sourceId TEXT, sourceVersionId TEXT, labId TEXT)');
  await ds.query('CREATE TABLE knowledge_source_entity(id TEXT PRIMARY KEY, status TEXT, publishedVersionId TEXT)');
  await ds.query('CREATE TABLE knowledge_source_version_entity(id TEXT PRIMARY KEY, status TEXT)');
  const vecExtension = new SqliteVecExtensionService(ds, logger);
  await vecExtension.ensureLoaded();
  const store = new KnowledgeVectorStoreService(ds, vecExtension, logger);
  return { ds, store };
}

async function addChunk(ds: DataSource, id: string, labId: string) {
  await ds.query('INSERT INTO knowledge_chunk_entity VALUES(?, ?, ?, ?)', [id, 's1', 'v1', labId]);
  await ds.query("INSERT OR IGNORE INTO knowledge_source_entity VALUES('s1','ready','v1')");
  await ds.query("INSERT OR IGNORE INTO knowledge_source_version_entity VALUES('v1','ready')");
}

it('configures the vec table, upserts embeddings, and returns lab-scoped KNN results ordered by distance', async () => {
  const { ds, store } = await makeStore();
  const result = await store.ensureConfigured({ dimension: 3, model: 'test-model' });
  expect(result.rebuilt).toBe(true);
  expect(await store.getConfig()).toEqual({ dimension: 3, model: 'test-model' });

  await addChunk(ds, 'a', 'lab-1');
  await addChunk(ds, 'b', 'lab-1');
  await addChunk(ds, 'c', 'lab-2'); // different lab, must be excluded
  await store.upsert('a' as never, [1, 0, 0]);
  await store.upsert('b' as never, [0, 1, 0]);
  await store.upsert('c' as never, [1, 0, 0]);

  const hits = await store.knn(['lab-1'] as never, [1, 0, 0], 5);
  expect(hits.map((h) => h.chunkId)).toEqual(['a', 'b']); // c excluded by lab scope
  expect(hits[0].distance).toBeLessThanOrEqual(hits[1].distance);
});

it('is idempotent for the same dimension+model (no rebuild)', async () => {
  const { store } = await makeStore();
  await store.ensureConfigured({ dimension: 3, model: 'm' });
  const again = await store.ensureConfigured({ dimension: 3, model: 'm' });
  expect(again.rebuilt).toBe(false);
});

it('rebuilds (drops embeddings) when the dimension changes', async () => {
  const { ds, store } = await makeStore();
  await store.ensureConfigured({ dimension: 3, model: 'm' });
  await addChunk(ds, 'a', 'lab-1');
  await store.upsert('a' as never, [1, 0, 0]);

  const changed = await store.ensureConfigured({ dimension: 4, model: 'm2' });
  expect(changed.rebuilt).toBe(true);
  expect(await store.getConfig()).toEqual({ dimension: 4, model: 'm2' });
  // Old embeddings were dropped with the table.
  const hits = await store.knn(['lab-1'] as never, [1, 0, 0, 0], 5);
  expect(hits).toEqual([]);
});

it('knn returns empty before the store is configured', async () => {
  const { store } = await makeStore();
  expect(await store.knn(['lab-1'] as never, [1, 0, 0], 5)).toEqual([]);
});
