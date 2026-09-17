import { existsSync } from 'node:fs';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { migratePersonalExecutionTraces } from './personal-execution-trace-migration';

const MIGRATION_ID = '202608190001-execution-journal-v2';
const CORRELATION_MIGRATION_ID = '202608200001-execution-event-correlation-columns';
const TIMELINE_MIGRATION_ID = '202608200002-task-timeline-message-columns';
const CONTEXT_CAPTURE_MIGRATION_ID = '202608211001-execution-context-capture-columns';
const STREAM_RECOVERY_MIGRATION_ID = '202609010001-stream-recovery-columns';
const INTERRUPTION_TIMEOUT_MIGRATION_ID = '202609040001-conversation-generation-interruption-timeout';

/** Versioned, transactional data migration. Schema changes are owned by the database bootstrap. */
@Injectable()
export class ExecutionJournalMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ExecutionJournalMigrationSeed.name) private readonly logger: PinoLogger,
    private readonly journal: ExecutionJournalService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.runMigrations());
    // Recovery closes model calls through the same SQLite write coordinator.
    // Run it after releasing the migration slot to avoid self-deadlocking the
    // non-reentrant per-DataSource queue during application bootstrap.
    const recovered = await this.journal.recoverOpenLifecycles(new Date(Date.now() - 5 * 60_000));
    if (recovered) this.logger.warn(`Recovered ${recovered} stale execution model calls`);
  }

  private async runMigrations(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const alreadyApplied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
    if (!alreadyApplied.length) await this.backupDatabase();
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      await this.applyStructuralMigration(manager);
      await manager.query(`UPDATE execution_trace_entity
        SET kind = CASE WHEN conversationId IS NOT NULL AND taskId IS NULL THEN 'conversation' ELSE 'task' END,
            startedAt = COALESCE(startedAt, createdAt),
            lastEventSequence = COALESCE((SELECT MAX(sequence) FROM trace_event_entity e WHERE e.traceId = execution_trace_entity.id), 0),
            schemaVersion = CASE WHEN schemaVersion < 2 THEN 2 ELSE schemaVersion END,
            metadata = COALESCE(metadata, '{"legacy":true,"backfilled":true}')`);
      await manager.query(`UPDATE trace_event_entity
        SET ingestedAt = COALESCE(ingestedAt, createdAt),
            idempotencyKey = COALESCE(idempotencyKey, 'legacy:' || traceId || ':' || sequence || ':' || id),
            payloadVersion = CASE WHEN payloadVersion < 2 THEN 1 ELSE payloadVersion END`);
      await manager.query(`UPDATE message_entity
        SET persistedAt = COALESCE(persistedAt, createdAt),
            lifecycleStatus = COALESCE(lifecycleStatus, 'legacy'),
            legacyTimestampPrecision = COALESCE(legacyTimestampPrecision, 'database_created_at')`);
      const foreignKeys = (await manager.query('PRAGMA foreign_key_check')) as unknown[];
      if (foreignKeys.length) throw new Error(`Execution journal migration failed foreign_key_check (${foreignKeys.length} violations)`);
      const integrity = (await manager.query('PRAGMA integrity_check')) as Array<Record<string, string>>;
      if (integrity.some((row) => row.integrity_check !== 'ok')) throw new Error('Execution journal migration failed integrity_check');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'structural-and-data', schemaVersion: 2, rollback: 'restore pre-migration VACUUM backup' }),
      ]);
    });
    await this.applyCorrelationMigration();
    await this.applyTimelineMigration();
    await this.applyContextCaptureMigration();
    await this.applyStreamRecoveryMigration();
    await this.applyInterruptionTimeoutMigration();
    await migratePersonalExecutionTraces(this.dataSource);
    this.logger.info(`Execution journal migration checked: ${MIGRATION_ID}`);
  }

  private async applyStreamRecoveryMigration(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [STREAM_RECOVERY_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;

      const addColumns = async (table: string, columns: Array<[string, string]>) => {
        const existing = new Set(((await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
        if (existing.size === 0) return;
        for (const [name, definition] of columns) {
          if (!existing.has(name)) await manager.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
        }
      };

      await addColumns('execution_model_call_entity', [['lastResponsePartAt', 'datetime']]);
      await addColumns('conversation_generation_run_entity', [
        ['errorCode', 'varchar'],
        ['canResend', 'boolean NOT NULL DEFAULT 0'],
        ['interruptedBackend', 'varchar'],
      ]);
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        STREAM_RECOVERY_MIGRATION_ID,
        JSON.stringify({ kind: 'structural', tables: ['execution_model_call_entity', 'conversation_generation_run_entity'] }),
      ]);
    });
  }

  private async applyInterruptionTimeoutMigration(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [INTERRUPTION_TIMEOUT_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;

      const existing = new Set(
        ((await manager.query('PRAGMA table_info("conversation_generation_run_entity")')) as Array<{ name: string }>).map((column) => column.name),
      );
      if (existing.size > 0 && !existing.has('interruptionTimeoutMs')) {
        await manager.query('ALTER TABLE "conversation_generation_run_entity" ADD COLUMN "interruptionTimeoutMs" integer');
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        INTERRUPTION_TIMEOUT_MIGRATION_ID,
        JSON.stringify({ kind: 'structural', table: 'conversation_generation_run_entity', column: 'interruptionTimeoutMs' }),
      ]);
    });
  }

  private async applyContextCaptureMigration(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [CONTEXT_CAPTURE_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;

      const addColumns = async (table: string, columns: Array<[string, string]>) => {
        if (!(await this.tableExists(manager, table))) return;
        const existing = new Set(((await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
        for (const [name, definition] of columns) {
          if (!existing.has(name)) await manager.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
        }
      };

      await addColumns('context_snapshot_entity', [
        ['modelCallId', 'varchar'],
        ['requestPreparedEventId', 'varchar'],
        ['activeCheckpointId', 'varchar'],
        ['logicalContextDigest', 'varchar'],
        ['providerRequestDigest', 'varchar'],
        ['transportCaptureLevel', "varchar NOT NULL DEFAULT 'logical_only'"],
      ]);
      await addColumns('context_checkpoint_entity', [
        ['modelCallId', 'varchar'],
        ['resumeModelCallId', 'varchar'],
        ['sourceExecutionSequenceStart', 'integer'],
        ['sourceExecutionSequenceEnd', 'integer'],
        ['startedAt', 'datetime'],
        ['completedAt', 'datetime'],
        ['failedAt', 'datetime'],
      ]);
      await manager.query(`CREATE TABLE IF NOT EXISTS context_checkpoint_source_entity (
        id varchar PRIMARY KEY NOT NULL, checkpointId varchar NOT NULL, ordinal integer NOT NULL, disposition varchar NOT NULL,
        sourceEventId varchar, sourceExecutionSequence integer, sourceMessageId varchar, sourcePartId varchar,
        sourceCheckpointId varchar, digest varchar, tokenEstimate integer,
        CONSTRAINT uq_checkpoint_source_ordinal UNIQUE (checkpointId, ordinal))`);
      await manager.query('CREATE INDEX IF NOT EXISTS idx_checkpoint_source_event ON context_checkpoint_source_entity(sourceEventId)');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_checkpoint_source_message ON context_checkpoint_source_entity(sourceMessageId)');

      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        CONTEXT_CAPTURE_MIGRATION_ID,
        JSON.stringify({
          kind: 'structural',
          schemaVersion: 2,
          tables: ['context_snapshot_entity', 'context_checkpoint_entity', 'context_checkpoint_source_entity'],
        }),
      ]);
    });
  }

  private async tableExists(manager: import('typeorm').EntityManager, table: string): Promise<boolean> {
    const rows = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])) as Array<{ name: string }>;
    return rows.length > 0;
  }

  private async applyTimelineMigration(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [TIMELINE_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      const existing = new Set(((await manager.query('PRAGMA table_info("message_entity")')) as Array<{ name: string }>).map((column) => column.name));
      const columns: Array<[string, string]> = [
        ['revisionOfMessageId', 'varchar'],
        ['firstPartAt', 'datetime'],
        ['cancelledAt', 'datetime'],
      ];
      for (const [name, definition] of columns) {
        if (!existing.has(name)) await manager.query(`ALTER TABLE "message_entity" ADD COLUMN "${name}" ${definition}`);
      }
      await manager.query('CREATE INDEX IF NOT EXISTS idx_message_revision ON message_entity(revisionOfMessageId)');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        TIMELINE_MIGRATION_ID,
        JSON.stringify({ kind: 'structural', schemaVersion: 2, table: 'message_entity' }),
      ]);
    });
  }

  private async applyCorrelationMigration(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [CORRELATION_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      const existing = new Set(((await manager.query('PRAGMA table_info("trace_event_entity")')) as Array<{ name: string }>).map((column) => column.name));
      const columns: Array<[string, string]> = [
        ['attemptId', 'varchar'],
        ['stepId', 'varchar'],
        ['stepVisitId', 'varchar'],
        ['toolCallId', 'varchar'],
        ['parentEventId', 'varchar'],
        ['status', 'varchar'],
        ['sourceOccurredAt', 'datetime'],
      ];
      for (const [name, definition] of columns) {
        if (!existing.has(name)) await manager.query(`ALTER TABLE "trace_event_entity" ADD COLUMN "${name}" ${definition}`);
      }
      await manager.query('CREATE INDEX IF NOT EXISTS idx_trace_event_attempt ON trace_event_entity(traceId, attemptId, sequence)');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_trace_event_step_visit ON trace_event_entity(traceId, stepVisitId, sequence)');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_trace_event_tool_call ON trace_event_entity(toolCallId)');
      const repairedTerminalTasks = await this.reconcileTerminalStepExecutions(manager);
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        CORRELATION_MIGRATION_ID,
        JSON.stringify({ kind: 'structural-and-data', schemaVersion: 2, table: 'trace_event_entity', repairedTerminalTasks }),
      ]);
    });
  }

  private async reconcileTerminalStepExecutions(manager: import('typeorm').EntityManager): Promise<number> {
    const taskTable = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='task_entity'")) as Array<{ name: string }>;
    if (!taskTable.length) return 0;
    const tasks = (await manager.query(
      "SELECT id, status, output, terminalOutcome, stepExecutions, updatedAt FROM task_entity WHERE status IN ('completed','failed','cancelled') AND stepExecutions IS NOT NULL",
    )) as Array<{
      id: string;
      status: 'completed' | 'failed' | 'cancelled';
      output?: string | null;
      terminalOutcome?: string | null;
      stepExecutions: string;
      updatedAt: string;
    }>;
    let repaired = 0;
    for (const task of tasks) {
      let records: Array<Record<string, unknown>>;
      try {
        records = JSON.parse(task.stepExecutions) as Array<Record<string, unknown>>;
      } catch {
        continue;
      }
      if (!Array.isArray(records) || !records.some((record) => record.status === 'running')) continue;
      let terminalSummary = task.output ?? null;
      try {
        const outcome = task.terminalOutcome ? (JSON.parse(task.terminalOutcome) as { summary?: unknown }) : null;
        if (typeof outcome?.summary === 'string') terminalSummary = outcome.summary;
      } catch {
        // Preserve the task output when legacy terminalOutcome JSON is malformed.
      }
      const terminalStepStatus = task.status === 'completed' ? 'completed' : 'failed';
      const reconciled = records.map((record) =>
        record.status === 'running'
          ? {
              ...record,
              status: terminalStepStatus,
              output: typeof terminalSummary === 'string' && terminalSummary.trim() ? terminalSummary : record.output,
              completedAt: record.completedAt ?? task.updatedAt,
            }
          : record,
      );
      await manager.query('UPDATE task_entity SET stepExecutions = ? WHERE id = ?', [JSON.stringify(reconciled), task.id]);
      repaired += 1;
    }
    return repaired;
  }

  private async applyStructuralMigration(manager: import('typeorm').EntityManager): Promise<void> {
    const addColumns = async (table: string, columns: Array<[string, string]>) => {
      const existing = new Set(((await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
      if (existing.size === 0) return;
      for (const [name, definition] of columns) {
        if (!existing.has(name)) await manager.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
      }
    };
    await addColumns('execution_trace_entity', [
      ['kind', "varchar NOT NULL DEFAULT 'task'"],
      ['generationRunId', 'varchar'],
      ['lastEventSequence', 'integer NOT NULL DEFAULT 0'],
      ['startedAt', 'datetime'],
      ['metadata', 'text'],
      ['schemaVersion', 'integer NOT NULL DEFAULT 1'],
    ]);
    await addColumns('trace_event_entity', [
      ['ingestedAt', 'datetime'],
      ['idempotencyKey', 'varchar'],
      ['modelCallId', 'varchar'],
      ['modelCallSequence', 'integer'],
      ['messageId', 'varchar'],
      ['checkpointId', 'varchar'],
      ['payloadVersion', 'integer NOT NULL DEFAULT 1'],
      ['redactionMetadata', 'text'],
    ]);
    await addColumns('message_entity', [
      ['executionId', 'varchar'],
      ['modelCallId', 'varchar'],
      ['generationRunId', 'varchar'],
      ['acceptedAt', 'datetime'],
      ['generationStartedAt', 'datetime'],
      ['completedAt', 'datetime'],
      ['failedAt', 'datetime'],
      ['persistedAt', 'datetime'],
      ['lifecycleStatus', "varchar NOT NULL DEFAULT 'legacy'"],
      ['legacyTimestampPrecision', 'varchar'],
      ['contextExcluded', 'boolean NOT NULL DEFAULT 0'],
      ['contextExcludedAt', 'datetime'],
      ['supersededAt', 'datetime'],
      ['supersessionReason', 'varchar'],
    ]);
    await addColumns('conversation_generation_run_entity', [
      ['errorCode', 'varchar'],
      ['canResend', 'boolean NOT NULL DEFAULT 0'],
      ['interruptedBackend', 'varchar'],
    ]);
    await manager.query(`CREATE TABLE IF NOT EXISTS execution_model_call_entity (
      id varchar PRIMARY KEY NOT NULL, executionId varchar NOT NULL, idempotencyKey varchar NOT NULL,
      attemptId varchar, stepId varchar, stepVisitId varchar, phase varchar NOT NULL DEFAULT 'initial', backendAttempt integer NOT NULL DEFAULT 1,
      providerKind varchar, modelId varchar, status varchar NOT NULL DEFAULT 'prepared', preparedAt datetime NOT NULL, sentAt datetime,
      responseStartedAt datetime, completedAt datetime, failedAt datetime, cancelledAt datetime, requestSnapshotId varchar,
      activeCheckpointId varchar, usage text, nextPartIndex integer NOT NULL DEFAULT 0, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT uq_model_call_attempt UNIQUE (executionId, idempotencyKey))`);
    await addColumns('execution_model_call_entity', [['lastResponsePartAt', 'datetime']]);
    await manager.query(`CREATE TABLE IF NOT EXISTS response_part_batch_entity (
      id varchar PRIMARY KEY NOT NULL, executionId varchar NOT NULL, modelCallId varchar NOT NULL, messageId varchar, eventId varchar,
      partIndexStart integer NOT NULL, partIndexEnd integer NOT NULL, partCount integer NOT NULL, byteLength integer NOT NULL, digest varchar NOT NULL,
      encoding varchar NOT NULL DEFAULT 'json', schemaVersion integer NOT NULL DEFAULT 1, firstOccurredAt datetime NOT NULL, lastOccurredAt datetime NOT NULL,
      body text, purged boolean NOT NULL DEFAULT 0, purgedAt datetime, purgeReason varchar, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT uq_response_batch_range UNIQUE (modelCallId, partIndexStart, partIndexEnd))`);
    await manager.query(
      'CREATE INDEX IF NOT EXISTS idx_response_batch_execution_call_range ON response_part_batch_entity(executionId, modelCallId, partIndexStart)',
    );
    const traceColumns = new Set(
      ((await manager.query('PRAGMA table_info("execution_trace_entity")')) as Array<{ name: string }>).map((column) => column.name),
    );
    if (['projectId', 'conversationId', 'generationRunId'].every((column) => traceColumns.has(column)))
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_trace_generation_run ON execution_trace_entity(projectId, conversationId, generationRunId) WHERE generationRunId IS NOT NULL',
      );
    await manager.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_trace_event_idempotency ON trace_event_entity(traceId, idempotencyKey) WHERE idempotencyKey IS NOT NULL',
    );
  }

  private async backupDatabase(): Promise<void> {
    const databases = (await this.dataSource.query('PRAGMA database_list')) as Array<{ name: string; file: string }>;
    const filename = databases.find((database) => database.name === 'main')?.file;
    if (!filename) return;
    const backup = `${filename}.${MIGRATION_ID}.backup`;
    if (existsSync(backup)) return;
    await this.dataSource.query(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
    this.logger.info(`Created pre-migration backup: ${backup}`);
  }
}
