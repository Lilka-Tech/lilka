import { afterAll, beforeAll, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { KnowledgeLabRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-lab.repository.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LILKA_SQLITE_ENTITIES } from '../../../shared/lilka-sqlite-test-db';

let db: DataSource;
let repository: KnowledgeLabRepositoryAdapter;
let projectId: ProjectEntity['id'];
beforeAll(async () => {
  db = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [LILKA_SQLITE_ENTITIES],
    synchronize: true,
  });
  await db.initialize();
  projectId = (await db.getRepository(ProjectEntity).save({ name: 'Concurrency QA' })).id;
  repository = new KnowledgeLabRepositoryAdapter(db.getRepository(KnowledgeLabEntity), {} as never);
}, 30_000);
afterAll(async () => {
  if (db?.isInitialized) await db.destroy();
});
test('serializes simultaneous create/rename, rejects duplicate names and retains independent Labs', async () => {
  const simultaneous = await Promise.allSettled([
    repository.create({ projectId, name: 'Repeated', tags: [] }),
    repository.create({ projectId, name: 'repeated', tags: [] }),
    repository.create({ projectId, name: 'Independent', tags: [] }),
  ]);
  expect(simultaneous.filter((value) => value.status === 'fulfilled')).toHaveLength(2);
  expect(simultaneous.filter((value) => value.status === 'rejected')).toHaveLength(1);
  let labs = await repository.findByProjectId(projectId);
  expect(labs).toHaveLength(2);
  const renamed = await Promise.allSettled(labs.map((lab) => repository.update(lab.id, { name: 'Same target' })));
  expect(renamed.filter((value) => value.status === 'fulfilled')).toHaveLength(1);
  expect(renamed.filter((value) => value.status === 'rejected')).toHaveLength(1);
  labs = await repository.findByProjectId(projectId);
  expect(labs).toHaveLength(2);
  expect(labs.filter((lab) => lab.name === 'Same target')).toHaveLength(1);
});
test('cancels pending jobs and removes FTS only for the deleted Lab in the same SQLite transaction', async () => {
  const deleted = await repository.create({
    projectId,
    name: 'Delete lifecycle',
    tags: [],
  });
  const retained = await repository.create({
    projectId,
    name: 'Keep lifecycle',
    tags: [],
  });
  await db.query('CREATE VIRTUAL TABLE knowledge_chunk_fts USING fts5(chunkId UNINDEXED, labId UNINDEXED, content)');
  await db.query('CREATE TABLE knowledge_audit_event (id TEXT, projectId TEXT, labId TEXT, action TEXT, actor TEXT, details TEXT, createdAt TEXT)');
  for (const lab of [deleted, retained]) {
    await db.query('INSERT INTO knowledge_chunk_fts (chunkId,labId,content) VALUES (?,?,?)', [lab.id, lab.id, 'Lifecycle indexed content']);
    await db.query(
      "INSERT INTO knowledge_ingestion_job_entity (id,projectId,labId,sourceId,idempotencyKey,status,stage,leaseOwner) VALUES (?,?,?,?,?,'running','extracting','owned-test')",
      [lab.id, projectId, lab.id, lab.id, lab.id],
    );
  }
  await repository.delete(deleted.id);
  expect(await db.query('SELECT * FROM knowledge_lab_entity WHERE id=?', [deleted.id])).toHaveLength(0);
  expect(await db.query('SELECT * FROM knowledge_chunk_fts WHERE labId=?', [deleted.id])).toHaveLength(0);
  expect(await db.query('SELECT status,leaseOwner FROM knowledge_ingestion_job_entity WHERE labId=?', [deleted.id])).toEqual([
    { status: 'cancelled', leaseOwner: null },
  ]);
  expect(await db.query('SELECT status FROM knowledge_ingestion_job_entity WHERE labId=?', [retained.id])).toEqual([{ status: 'running' }]);
  expect(await db.query('SELECT * FROM knowledge_chunk_fts WHERE labId=?', [retained.id])).toHaveLength(1);
});
test('rolls back Lab deletion when an existing search index cannot be updated', async () => {
  const lab = await repository.create({
    projectId,
    name: 'Delete must rollback',
    tags: [],
  });
  await db.query('DROP TABLE knowledge_chunk_fts');
  await db.query('CREATE TABLE knowledge_chunk_fts (labId TEXT)');
  await db.query('INSERT INTO knowledge_chunk_fts VALUES (?)', [lab.id]);
  await db.query("CREATE TRIGGER reject_fts_delete BEFORE DELETE ON knowledge_chunk_fts BEGIN SELECT RAISE(ABORT, 'FTS write blocked'); END");
  await expect(repository.delete(lab.id)).rejects.toThrow('FTS write blocked');
  expect((await repository.findById(lab.id)).id).toBe(lab.id);
  expect(await db.query('SELECT * FROM knowledge_chunk_fts WHERE labId=?', [lab.id])).toHaveLength(1);
});
