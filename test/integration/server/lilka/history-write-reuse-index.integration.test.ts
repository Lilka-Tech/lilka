import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HistoryWriteSchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-write-schema-migration.seed';
import { MemoryCurationSchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/memory-curation-schema-migration.seed';

it('adds an idempotent reuse index to the legacy schema without losing audit rows', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    const prior = new MemoryCurationSchemaMigrationSeed(db);
    await prior.onApplicationBootstrap();
    await db.query(
      "INSERT INTO memory_curation_write_entity(id,taskId,triggerExecutionId,backend,scopeType,operation,requestHash,status) VALUES ('old','task','trigger','operational','user','memory_write_page','hash','completed')",
    );
    const migration = new HistoryWriteSchemaMigrationSeed(db, prior);
    await migration.onApplicationBootstrap();
    await migration.onApplicationBootstrap();
    expect(await db.query('SELECT id,requestHash,scopeId FROM memory_curation_write_entity')).toEqual([{ id: 'old', requestHash: 'hash', scopeId: null }]);
    const indexes = await db.query('PRAGMA index_list(memory_curation_write_entity)');
    expect(indexes.filter((index: any) => index.name === 'IDX_memory_curation_write_reuse')).toHaveLength(1);
    const plan = await db.query(
      'EXPLAIN QUERY PLAN SELECT * FROM memory_curation_write_entity WHERE backend=? AND scopeType=? AND scopeId=? AND requestHash=? AND status=? AND supersededByBatchId IS NULL ORDER BY createdAt DESC,id DESC LIMIT 1',
      ['operational', 'user', 'owner', 'hash', 'completed'],
    );
    expect(plan.some((step: any) => step.detail.includes('IDX_memory_curation_write_reuse'))).toBe(true);
    expect(plan.some((step: any) => /SCAN |TEMP B-TREE/.test(step.detail))).toBe(false);
  } finally {
    await db.destroy();
  }
});
