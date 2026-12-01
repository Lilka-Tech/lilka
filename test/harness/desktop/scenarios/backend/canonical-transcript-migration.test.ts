import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { migrateCanonicalTranscriptBatchSchema, CANONICAL_TRANSCRIPT_BATCH_MIGRATION_ID } from '@/server/lilka/bootstrap/initialize-lilka-data-source';

async function location() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'canonical-schema-'));
  return { root, database: path.join(root, 'fixture.sqlite') };
}

test('additive canonical migration survives restart and never invents raw data from a redacted legacy body', async () => {
  const f = await location();
  let db = await new DataSource({ type: 'sqlite', database: f.database, entities: [] }).initialize();
  try {
    await db.query('CREATE TABLE response_part_batch_entity(id TEXT PRIMARY KEY,body TEXT,byteLength INTEGER)');
    await db.query("INSERT INTO response_part_batch_entity VALUES('legacy','[REDACTED]',10)");
    await migrateCanonicalTranscriptBatchSchema(db);
    await migrateCanonicalTranscriptBatchSchema(db);
    await db.destroy();
    db = await new DataSource({ type: 'sqlite', database: f.database, entities: [] }).initialize();
    await migrateCanonicalTranscriptBatchSchema(db);
    expect(await db.query('SELECT body,canonicalBody,canonicalDigest,canonicalByteLength FROM response_part_batch_entity')).toEqual([
      { body: '[REDACTED]', canonicalBody: null, canonicalDigest: null, canonicalByteLength: null },
    ]);
    expect((await db.query('SELECT count(*) n FROM lilka_schema_migration WHERE id=?', [CANONICAL_TRANSCRIPT_BATCH_MIGRATION_ID]))[0].n).toBe(1);
  } finally { if (db.isInitialized) await db.destroy(); await rm(f.root, { recursive: true, force: true }); }
});

test('private canonical columns are excluded from ordinary TypeORM entity reads', async () => {
  const f = await location();
  const db = await new DataSource({ type: 'sqlite', database: f.database, entities: [ResponsePartBatchEntity], synchronize: true }).initialize();
  try {
    const repo = db.getRepository(ResponsePartBatchEntity);
    const saved = await repo.save({ executionId: crypto.randomUUID(), modelCallId: crypto.randomUUID(), partIndexStart: 0, partIndexEnd: 0,
      partCount: 1, byteLength: 10, digest: 'redacted-digest', body: '[REDACTED]', firstOccurredAt: new Date(), lastOccurredAt: new Date(),
      canonicalBody: 'PRIVATE_ORIGINAL', canonicalDigest: 'canonical-digest', canonicalByteLength: 16 });
    const ordinary = await repo.findOneByOrFail({ id: saved.id });
    expect(ordinary.body).toBe('[REDACTED]');
    expect(JSON.stringify(ordinary)).not.toContain('PRIVATE_ORIGINAL');
    expect(ordinary.canonicalBody).toBeUndefined();
    expect(ordinary.canonicalDigest).toBeUndefined();
    expect(ordinary.canonicalByteLength).toBeUndefined();
    expect((await db.query('SELECT canonicalBody FROM response_part_batch_entity WHERE id=?', [saved.id]))[0].canonicalBody).toBe('PRIVATE_ORIGINAL');
  } finally { await db.destroy(); await rm(f.root, { recursive: true, force: true }); }
});
