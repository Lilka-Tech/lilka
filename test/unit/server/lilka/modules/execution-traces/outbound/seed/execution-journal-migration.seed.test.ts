import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ExecutionJournalMigrationSeed } from '@/server/lilka/execution-traces/outbound/seed/execution-journal-migration.seed';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ExecutionJournalMigrationSeed', () => {
  it('backfills a legacy fixture once and records a durable migration marker', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query(
        'CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, conversationId varchar, taskId varchar, kind varchar, startedAt datetime, createdAt datetime, lastEventSequence integer, schemaVersion integer, metadata text, projectId varchar NOT NULL)',
      );
      await dataSource.query(
        'CREATE TABLE trace_event_entity (id varchar PRIMARY KEY, traceId varchar, sequence integer, ingestedAt datetime, createdAt datetime, idempotencyKey varchar, payloadVersion integer)',
      );
      await dataSource.query(
        'CREATE TABLE message_entity (id varchar PRIMARY KEY, persistedAt datetime, createdAt datetime, lifecycleStatus varchar, legacyTimestampPrecision varchar)',
      );
      await dataSource.query("INSERT INTO execution_trace_entity VALUES ('e1','c1',NULL,NULL,NULL,'2026-01-01',NULL,1,NULL,'project')");
      await dataSource.query("INSERT INTO trace_event_entity VALUES ('v1','e1',1,NULL,'2026-01-01',NULL,1)");
      await dataSource.query("INSERT INTO message_entity VALUES ('m1',NULL,'2026-01-01',NULL,NULL)");
      // Production recovery takes the same serialized SQLite write slot. This
      // must execute after the migration releases its slot, not deadlock inside it.
      const journal = { recoverOpenLifecycles: async () => serializeDataSourceWrite(dataSource, async () => 0) };
      const migration = new ExecutionJournalMigrationSeed(dataSource, createPinoLoggerMock() as never, journal as never);
      await migration.runPostListenBootstrap();
      await migration.runPostListenBootstrap();
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      const trace = (await dataSource.query("SELECT * FROM execution_trace_entity WHERE id='e1'")) as Array<Record<string, unknown>>;
      expect(markers).toHaveLength(7);
      expect(markers.some((marker) => marker.id === '202609040001-conversation-generation-interruption-timeout')).toBe(true);
      expect(trace[0]?.kind).toBe('conversation');
      expect(trace[0]?.lastEventSequence).toBe(1);
      const eventColumns = (await dataSource.query('PRAGMA table_info(trace_event_entity)')) as Array<{ name: string }>;
      expect(eventColumns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['attemptId', 'stepId', 'stepVisitId', 'toolCallId', 'parentEventId', 'status', 'sourceOccurredAt']),
      );
      const messageColumns = (await dataSource.query('PRAGMA table_info(message_entity)')) as Array<{ name: string }>;
      expect(messageColumns.map((column) => column.name)).toEqual(expect.arrayContaining(['revisionOfMessageId', 'firstPartAt', 'cancelledAt']));
    } finally {
      await dataSource.destroy();
    }
  });

  it('adds stream recovery columns when the original journal migration was already applied', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      for (const id of [
        '202608190001-execution-journal-v2',
        '202608200001-execution-event-correlation-columns',
        '202608200002-task-timeline-message-columns',
        '202608211001-execution-context-capture-columns',
      ])
        await dataSource.query('INSERT INTO lilka_schema_migration VALUES (?, CURRENT_TIMESTAMP, NULL)', [id]);
      await dataSource.query('CREATE TABLE execution_model_call_entity (id varchar PRIMARY KEY, status varchar)');
      await dataSource.query('CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, projectId varchar NOT NULL, taskId varchar)');
      await dataSource.query('CREATE TABLE conversation_generation_run_entity (id varchar PRIMARY KEY, status varchar)');
      const migration = new ExecutionJournalMigrationSeed(dataSource, createPinoLoggerMock() as never, { recoverOpenLifecycles: async () => 0 } as never);

      await migration.runPostListenBootstrap();
      await migration.runPostListenBootstrap();

      const modelCallColumns = (await dataSource.query('PRAGMA table_info(execution_model_call_entity)')) as Array<{ name: string }>;
      expect(modelCallColumns.map((column) => column.name)).toContain('lastResponsePartAt');
      const generationRunColumns = (await dataSource.query('PRAGMA table_info(conversation_generation_run_entity)')) as Array<{ name: string }>;
      expect(generationRunColumns.map((column) => column.name)).toEqual(expect.arrayContaining(['errorCode', 'canResend', 'interruptedBackend']));
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202609010001-stream-recovery-columns'")).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });

  it('applies missing correlation columns even when the v2 marker already exists', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await dataSource.query("INSERT INTO lilka_schema_migration VALUES ('202608190001-execution-journal-v2', CURRENT_TIMESTAMP, NULL)");
      await dataSource.query(
        'CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, conversationId varchar, taskId varchar, createdAt datetime, kind varchar, startedAt datetime, lastEventSequence integer, schemaVersion integer, metadata text, projectId varchar NOT NULL)',
      );
      await dataSource.query(
        'CREATE TABLE trace_event_entity (id varchar PRIMARY KEY, traceId varchar, sequence integer, createdAt datetime, ingestedAt datetime, idempotencyKey varchar, payloadVersion integer)',
      );
      await dataSource.query(
        'CREATE TABLE message_entity (id varchar PRIMARY KEY, createdAt datetime, persistedAt datetime, lifecycleStatus varchar, legacyTimestampPrecision varchar)',
      );
      await dataSource.query(
        'CREATE TABLE task_entity (id varchar PRIMARY KEY, status varchar, output text, terminalOutcome text, stepExecutions text, updatedAt datetime)',
      );
      await dataSource.query('INSERT INTO task_entity VALUES (?, ?, ?, ?, ?, ?)', [
        'task-1',
        'completed',
        'terminal summary',
        JSON.stringify({ status: 'completed', summary: 'terminal summary' }),
        JSON.stringify([{ stepId: 'step-1', attempt: 2, status: 'running', output: null }]),
        '2026-08-20 12:00:00',
      ]);
      const migration = new ExecutionJournalMigrationSeed(dataSource, createPinoLoggerMock() as never, { recoverOpenLifecycles: async () => 0 } as never);

      await migration.runPostListenBootstrap();

      const eventColumns = (await dataSource.query('PRAGMA table_info(trace_event_entity)')) as Array<{ name: string }>;
      expect(eventColumns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['attemptId', 'stepId', 'stepVisitId', 'toolCallId', 'parentEventId', 'status', 'sourceOccurredAt']),
      );
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608200001-execution-event-correlation-columns'")).toHaveLength(1);
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608200002-task-timeline-message-columns'")).toHaveLength(1);
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608211001-execution-context-capture-columns'")).toHaveLength(1);
      const [task] = (await dataSource.query("SELECT stepExecutions FROM task_entity WHERE id='task-1'")) as Array<{ stepExecutions: string }>;
      expect(JSON.parse(task.stepExecutions)).toEqual([
        expect.objectContaining({ stepId: 'step-1', attempt: 2, status: 'completed', output: 'terminal summary', completedAt: '2026-08-20 12:00:00' }),
      ]);
    } finally {
      await dataSource.destroy();
    }
  });

  it('adds context capture columns and creates checkpoint source table on legacy fixtures', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await dataSource.query("INSERT INTO lilka_schema_migration VALUES ('202608190001-execution-journal-v2', CURRENT_TIMESTAMP, NULL)");
      await dataSource.query("INSERT INTO lilka_schema_migration VALUES ('202608200001-execution-event-correlation-columns', CURRENT_TIMESTAMP, NULL)");
      await dataSource.query("INSERT INTO lilka_schema_migration VALUES ('202608200002-task-timeline-message-columns', CURRENT_TIMESTAMP, NULL)");
      await dataSource.query('CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, projectId varchar NOT NULL, taskId varchar)');
      await dataSource.query(
        'CREATE TABLE context_snapshot_entity (id varchar PRIMARY KEY, traceId varchar NOT NULL, taskId varchar, stepId varchar, spanId varchar, schemaVersion integer NOT NULL DEFAULT 1, context text, bodyDigest varchar, byteLength integer NOT NULL DEFAULT 0, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)',
      );
      await dataSource.query(
        'CREATE TABLE context_checkpoint_entity (id varchar PRIMARY KEY, ownerType varchar NOT NULL, ownerId varchar NOT NULL, version integer NOT NULL, previousCheckpointId varchar, idempotencyKey varchar NOT NULL, reason varchar NOT NULL, status varchar NOT NULL, sourceReferences text NOT NULL DEFAULT "[]", sourceStartReference varchar, sourceEndReference varchar, summary text, retainedSourceReferences text NOT NULL DEFAULT "[]", tokensBefore integer NOT NULL DEFAULT 0, summaryTokens integer NOT NULL DEFAULT 0, retainedTokens integer NOT NULL DEFAULT 0, tokensAfter integer NOT NULL DEFAULT 0, modelMetadata text, policyVersion varchar NOT NULL DEFAULT "context-checkpoint/v1", traceId varchar, contextSnapshotId varchar, traceEventId varchar, failure text, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)',
      );
      const migration = new ExecutionJournalMigrationSeed(dataSource, createPinoLoggerMock() as never, { recoverOpenLifecycles: async () => 0 } as never);

      await migration.runPostListenBootstrap();

      const snapshotColumns = (await dataSource.query('PRAGMA table_info(context_snapshot_entity)')) as Array<{ name: string }>;
      expect(snapshotColumns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['modelCallId', 'requestPreparedEventId', 'activeCheckpointId', 'transportCaptureLevel']),
      );
      const checkpointColumns = (await dataSource.query('PRAGMA table_info(context_checkpoint_entity)')) as Array<{ name: string }>;
      expect(checkpointColumns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['modelCallId', 'resumeModelCallId', 'startedAt', 'completedAt', 'failedAt']),
      );
      expect(await dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='context_checkpoint_source_entity'")).toHaveLength(1);
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608211001-execution-context-capture-columns'")).toHaveLength(1);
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

      await expect(migration.runPostListenBootstrap()).rejects.toThrow('injected migration failure');
      const columns = (await dataSource.query('PRAGMA table_info(message_entity)')) as Array<{ name: string }>;
      expect(columns.map((column) => column.name)).not.toContain('persistedAt');
      expect((await dataSource.query("SELECT body FROM message_entity WHERE id='m1'")) as Array<{ body: string }>).toEqual([{ body: 'legacy-content' }]);
      expect(await dataSource.query('SELECT * FROM lilka_schema_migration')).toHaveLength(0);
    } finally {
      await dataSource.destroy();
    }
  });
});
