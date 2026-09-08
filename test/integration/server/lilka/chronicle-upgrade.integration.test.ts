import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import {
  CHRONICLE_ENTRIES_MIGRATION_ID,
  HISTORY_SCHEMA_MIGRATION_ID,
  HistorySchemaMigrationSeed,
} from '@/server/lilka/memories/outbound/seed/history-schema-migration.seed';

it('upgrades an existing disk database without rewriting legacy Chronicle evidence and survives reopen', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-chronicle-upgrade-'));
  const options = { type: 'sqlite' as const, database: join(directory, 'fixture.db'), synchronize: false, entities: [ChronicleEntity] };
  let db = await new DataSource(options).initialize();
  try {
    await db.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY, appliedAt datetime, metadata text)');
    await db.query('INSERT INTO lilka_schema_migration VALUES (?, CURRENT_TIMESTAMP, ?)', [HISTORY_SCHEMA_MIGRATION_ID, '{"fixture":"legacy"}']);
    await db.query(`CREATE TABLE chronicle_entity (id varchar PRIMARY KEY, scopeType varchar, scopeId varchar,
      localDate varchar, revision integer, summary text, sources text, batchId varchar, taskId varchar,
      agencyVersion varchar, promptVersion varchar, createdAt datetime)`);
    const id = randomUUID();
    const source = { id: randomUUID(), kind: 'conversation', hash: 'a'.repeat(64), observedAt: '2026-09-07T12:00:00Z', localDate: '2026-09-07' };
    await db.query('INSERT INTO chronicle_entity VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      id,
      'user',
      randomUUID(),
      '2026-09-07',
      3,
      'Legacy synthetic summary',
      JSON.stringify([source]),
      randomUUID(),
      randomUUID(),
      'user-edited',
      'legacy',
      '2026-09-07 12:00:00',
    ]);
    const before = (await db.query('SELECT * FROM chronicle_entity'))[0];
    await db.query(`CREATE TABLE curation_batch_entity (id varchar PRIMARY KEY, batchKey varchar, purpose varchar,
      authority text, sources text, state varchar, leaseToken varchar, leaseUntil datetime, attempts integer,
      errorCode text, createdAt datetime)`);
    const legacyBatchId = randomUUID();
    await db.query('INSERT INTO curation_batch_entity (id, batchKey, purpose, authority, sources, state, attempts) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      legacyBatchId,
      'legacy-resume-fixture',
      'memory',
      '{}',
      '[]',
      'pending',
      0,
    ]);
    await new HistorySchemaMigrationSeed(db).onApplicationBootstrap();
    await db.destroy();
    db = await new DataSource(options).initialize();
    await new HistorySchemaMigrationSeed(db).onApplicationBootstrap();
    const { entries, ...after } = (await db.query('SELECT * FROM chronicle_entity'))[0];
    expect(after).toEqual(before);
    expect(entries).toBeNull();
    expect((await db.getRepository(ChronicleEntity).findOneByOrFail({ id })).sources).toEqual([source]);
    expect(await db.query('SELECT * FROM lilka_schema_migration WHERE id = ?', [CHRONICLE_ENTRIES_MIGRATION_ID])).toHaveLength(1);
    expect(await db.query("SELECT name FROM sqlite_master WHERE name = 'history_setting_entity'")).toHaveLength(0);
    expect(
      (await db.query('SELECT reassessmentResumeConsent FROM curation_batch_entity WHERE id = ?', [legacyBatchId]))[0].reassessmentResumeConsent,
    ).toBeNull();
  } finally {
    if (db.isInitialized) await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
