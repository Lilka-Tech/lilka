import { expect, test } from 'bun:test';
import { DataSource } from 'typeorm';
import { KnowledgeReconciliationService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-reconciliation.service';

test('recovers a dead local owner before lease expiry without interrupting a live owner or losing published search', async () => {
  const child = Bun.spawn([process.execPath, '-e', 'process.exit(0)']);
  await child.exited;
  const db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [] });
  await db.initialize();
  try {
    await db.query(
      'CREATE TABLE knowledge_ingestion_job_entity (id TEXT,sourceId TEXT,sourceVersionId TEXT,status TEXT,stage TEXT,errorMessage TEXT,leaseOwner TEXT,leaseExpiresAt TEXT)',
    );
    await db.query('CREATE TABLE knowledge_source_entity (id TEXT,status TEXT,publishedVersionId TEXT,syncEnabled INTEGER)');
    await db.query('CREATE TABLE knowledge_source_version_entity (id TEXT,status TEXT,errorMessage TEXT)');
    await db.query("INSERT INTO knowledge_source_entity VALUES ('dead','indexing','published',1),('live','indexing',NULL,1)");
    await db.query("INSERT INTO knowledge_source_version_entity VALUES ('unfinished','indexing',NULL),('published','ready',NULL)");
    const future = new Date(Date.now() + 600000).toISOString();
    await db.query(
      "INSERT INTO knowledge_ingestion_job_entity VALUES ('dead-job','dead','unfinished','running','indexing',NULL,?,?),('live-job','live',NULL,'running','indexing',NULL,?,?)",
      [`local:${child.pid}`, future, `local:${process.pid}`, future],
    );
    await new KnowledgeReconciliationService(
      db,
      { getConfig: async () => null } as never,
      { model: 'fixture-model' } as never,
      { info() {}, warn() {} } as never,
    ).onModuleInit();
    expect((await db.query("SELECT status,stage,leaseOwner FROM knowledge_ingestion_job_entity WHERE id='dead-job'"))[0]).toEqual({
      status: 'failed',
      stage: 'recovered',
      leaseOwner: null,
    });
    expect((await db.query("SELECT status FROM knowledge_ingestion_job_entity WHERE id='live-job'"))[0].status).toBe('running');
    expect((await db.query("SELECT status FROM knowledge_source_entity WHERE id='dead'"))[0].status).toBe('ready');
    expect((await db.query("SELECT status FROM knowledge_source_entity WHERE id='live'"))[0].status).toBe('indexing');
    expect((await db.query("SELECT status FROM knowledge_source_version_entity WHERE id='unfinished'"))[0].status).toBe('failed');
    expect((await db.query("SELECT status FROM knowledge_source_version_entity WHERE id='published'"))[0].status).toBe('ready');
  } finally {
    await db.destroy();
  }
});
