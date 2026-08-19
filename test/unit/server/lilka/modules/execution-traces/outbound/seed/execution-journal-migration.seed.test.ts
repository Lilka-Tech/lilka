import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ExecutionJournalMigrationSeed } from '@/server/lilka/execution-traces/outbound/seed/execution-journal-migration.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ExecutionJournalMigrationSeed', () => {
  it('backfills a legacy fixture once and records a durable migration marker', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query(
        'CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, conversationId varchar, taskId varchar, kind varchar, startedAt datetime, createdAt datetime, lastEventSequence integer, schemaVersion integer, metadata text)',
      );
      await dataSource.query(
        'CREATE TABLE trace_event_entity (id varchar PRIMARY KEY, traceId varchar, sequence integer, ingestedAt datetime, createdAt datetime, idempotencyKey varchar, payloadVersion integer)',
      );
      await dataSource.query(
        'CREATE TABLE message_entity (id varchar PRIMARY KEY, persistedAt datetime, createdAt datetime, lifecycleStatus varchar, legacyTimestampPrecision varchar)',
      );
      await dataSource.query("INSERT INTO execution_trace_entity VALUES ('e1','c1',NULL,NULL,NULL,'2026-01-01',NULL,1,NULL)");
      await dataSource.query("INSERT INTO trace_event_entity VALUES ('v1','e1',1,NULL,'2026-01-01',NULL,1)");
      await dataSource.query("INSERT INTO message_entity VALUES ('m1',NULL,'2026-01-01',NULL,NULL)");
      const journal = { recoverOpenLifecycles: async () => 0 };
      const migration = new ExecutionJournalMigrationSeed(dataSource, createPinoLoggerMock() as never, journal as never);
      await migration.onApplicationBootstrap();
      await migration.onApplicationBootstrap();
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      const trace = (await dataSource.query("SELECT * FROM execution_trace_entity WHERE id='e1'")) as Array<Record<string, unknown>>;
      expect(markers).toHaveLength(1);
      expect(trace[0]?.kind).toBe('conversation');
      expect(trace[0]?.lastEventSequence).toBe(1);
    } finally {
      await dataSource.destroy();
    }
  });

  it('rolls structural changes back and preserves legacy content when marker commit fails', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await dataSource.query('CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, conversationId varchar, taskId varchar, createdAt datetime)');
      await dataSource.query('CREATE TABLE trace_event_entity (id varchar PRIMARY KEY, traceId varchar, sequence integer, createdAt datetime)');
      await dataSource.query('CREATE TABLE message_entity (id varchar PRIMARY KEY, createdAt datetime, body text)');
      await dataSource.query("INSERT INTO execution_trace_entity VALUES ('e1','c1',NULL,'2026-01-01')");
      await dataSource.query("INSERT INTO trace_event_entity VALUES ('v1','e1',1,'2026-01-01')");
      await dataSource.query("INSERT INTO message_entity VALUES ('m1','2026-01-01','legacy-content')");
      await dataSource.query(
        "CREATE TRIGGER reject_journal_marker BEFORE INSERT ON lilka_schema_migration BEGIN SELECT RAISE(ABORT, 'injected migration failure'); END",
      );
      const migration = new ExecutionJournalMigrationSeed(dataSource, createPinoLoggerMock() as never, { recoverOpenLifecycles: async () => 0 } as never);

      await expect(migration.onApplicationBootstrap()).rejects.toThrow('injected migration failure');
      const columns = (await dataSource.query('PRAGMA table_info(message_entity)')) as Array<{ name: string }>;
      expect(columns.map((column) => column.name)).not.toContain('persistedAt');
      expect((await dataSource.query("SELECT body FROM message_entity WHERE id='m1'")) as Array<{ body: string }>).toEqual([{ body: 'legacy-content' }]);
      expect(await dataSource.query('SELECT * FROM lilka_schema_migration')).toHaveLength(0);
    } finally {
      await dataSource.destroy();
    }
  });
});
