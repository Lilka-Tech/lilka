import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { initializeLilkaDataSource } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { diagnosticStorageUsage, migrateDiagnosticStorageBudget } from '@/server/lilka/messages/journal/application/services/diagnostic-storage-budget';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';

describe('initializeLilkaDataSource additive SQLite schema reconciliation', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('adds missing entity columns like hook_action_entity.parallel on existing databases without rebuilding tables', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-schema-sync-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'lilka.db');

    const seedDs = new DataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: false,
      entities: [],
    });
    await seedDs.initialize();
    await seedDs.query(`
      CREATE TABLE hook_definition_entity (
        id varchar PRIMARY KEY NOT NULL,
        ownerType varchar NOT NULL,
        ownerId varchar NOT NULL,
        event varchar NOT NULL,
        resolution varchar NOT NULL DEFAULT ('compose'),
        enabled boolean NOT NULL DEFAULT (1),
        "order" integer NOT NULL DEFAULT (0),
        condition text,
        decisionPrelude text,
        revision integer NOT NULL DEFAULT (1),
        migrationSource text,
        createdAt datetime NOT NULL DEFAULT (datetime('now')),
        updatedAt datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await seedDs.query(`
      CREATE TABLE hook_action_entity (
        id varchar PRIMARY KEY NOT NULL,
        hookDefinitionId varchar NOT NULL,
        kind varchar NOT NULL,
        enabled boolean NOT NULL DEFAULT (1),
        "order" integer NOT NULL DEFAULT (0),
        condition text,
        config text NOT NULL,
        failurePolicy text NOT NULL,
        revision integer NOT NULL DEFAULT (1),
        createdAt datetime NOT NULL DEFAULT (datetime('now')),
        updatedAt datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await seedDs.query(`INSERT INTO hook_definition_entity (id, ownerType, ownerId, event) VALUES ('def-1', 'project', 'proj-1', 'tool_calling_before')`);
    await seedDs.query(
      `INSERT INTO hook_action_entity (id, hookDefinitionId, kind, config, failurePolicy) VALUES ('act-1', 'def-1', 'transform', '{}', '{"kind":"continue"}')`,
    );
    await seedDs.destroy();

    const upgraded = await initializeLilkaDataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: false,
      entities: [HookDefinitionEntity, HookActionEntity],
    });
    try {
      const definitions = await upgraded.getRepository(HookDefinitionEntity).find({ relations: { actions: true } });
      expect(definitions).toHaveLength(1);
      expect(definitions[0]?.actions).toHaveLength(1);
      expect(Boolean(definitions[0]?.actions[0]?.parallel)).toBe(false);
    } finally {
      await upgraded.destroy();
    }
  });

  it('reconciles additive diagnostic columns like execution_model_call_entity.credentialId and refreshes budget triggers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-diagnostic-upgrade-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'lilka.db');

    const seedDs = new DataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: true,
      entities: [ExecutionTraceEntity, TraceEventEntity, ResponsePartBatchEntity],
    });
    await seedDs.initialize();
    await seedDs.query(`
      CREATE TABLE execution_model_call_entity (
        id varchar PRIMARY KEY NOT NULL,
        executionId varchar NOT NULL,
        idempotencyKey varchar NOT NULL,
        attemptId varchar,
        stepId varchar,
        stepVisitId varchar,
        phase varchar NOT NULL DEFAULT ('initial'),
        backendAttempt integer NOT NULL DEFAULT (1),
        providerKind varchar,
        modelId varchar,
        status varchar NOT NULL DEFAULT ('prepared'),
        preparedAt datetime NOT NULL,
        sentAt datetime,
        responseStartedAt datetime,
        lastResponsePartAt datetime,
        completedAt datetime,
        failedAt datetime,
        cancelledAt datetime,
        requestSnapshotId varchar,
        activeCheckpointId varchar,
        usage text,
        nextPartIndex integer NOT NULL DEFAULT (0),
        createdAt datetime NOT NULL DEFAULT (datetime('now')),
        updatedAt datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await migrateDiagnosticStorageBudget(seedDs);
    await seedDs.getRepository(ExecutionTraceEntity).insert({
      id: 'trace-1',
      kind: 'conversation',
      status: 'running',
      conversationId: 'conv-1',
      startedAt: new Date(),
    });
    await seedDs.query(
      `INSERT INTO execution_model_call_entity (id, executionId, idempotencyKey, phase, backendAttempt, providerKind, modelId, status, preparedAt, nextPartIndex)
       VALUES ('call-1', 'trace-1', 'idem-1', 'initial', 1, 'openai', 'gpt-5', 'prepared', datetime('now'), 0)`,
    );
    const usageBefore = await diagnosticStorageUsage(seedDs.manager);
    await seedDs.destroy();

    const upgraded = await initializeLilkaDataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: false,
      entities: [ExecutionTraceEntity, ExecutionModelCallEntity, TraceEventEntity, ResponsePartBatchEntity],
    });
    try {
      const usageAfterBoot = await diagnosticStorageUsage(upgraded.manager);
      expect(Number(usageAfterBoot.usedBytes)).toBe(Number(usageBefore.usedBytes));
      expect(Number(usageAfterBoot.usedRows)).toBe(Number(usageBefore.usedRows));

      const [accounted] = await upgraded.query(`SELECT columnSignature FROM diagnostic_storage_accounted_table WHERE tableName='execution_model_call_entity'`);
      const signature = JSON.parse(accounted.columnSignature) as { columns: string[]; fixed: string[] };
      expect(signature.columns).toContain('credentialId');

      const credentialValue = 'cred-account-alpha-12345';
      await upgraded.getRepository(ExecutionModelCallEntity).update({ id: 'call-1' }, { credentialId: credentialValue });
      const usageAfterUpdate = await diagnosticStorageUsage(upgraded.manager);
      expect(Number(usageAfterUpdate.usedBytes) - Number(usageAfterBoot.usedBytes)).toBe(Buffer.byteLength(credentialValue, 'utf8'));

      await upgraded.getRepository(ExecutionModelCallEntity).delete({ id: 'call-1' });
      const usageAfterDelete = await diagnosticStorageUsage(upgraded.manager);
      expect(Number(usageAfterDelete.usedRows)).toBe(Number(usageBefore.usedRows) - 2);
    } finally {
      await upgraded.destroy();
    }
  });

  it('reconciles additive non-empty default columns and refreshes trace_event_entity terminal triggers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-diagnostic-default-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'lilka.db');

    const db = await new DataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: true,
      entities: [ExecutionTraceEntity, ExecutionModelCallEntity, TraceEventEntity, ResponsePartBatchEntity],
    }).initialize();
    try {
      await migrateDiagnosticStorageBudget(db);
      await db.getRepository(ExecutionTraceEntity).insert({
        id: 'trace-1',
        kind: 'conversation',
        status: 'running',
        conversationId: 'conv-1',
        startedAt: new Date(),
      });
      await db.getRepository(TraceEventEntity).insert({
        id: 'evt-1',
        traceId: 'trace-1',
        sequence: 1,
        type: 'execution.started',
        actorType: 'system',
        source: 'test',
        occurredAt: new Date(),
        ingestedAt: new Date(),
      });
      const before = await diagnosticStorageUsage(db.manager);

      await db.query(`ALTER TABLE "trace_event_entity" ADD COLUMN "extraTag" varchar NOT NULL DEFAULT ('tag-value')`);
      await migrateDiagnosticStorageBudget(db);

      const after = await diagnosticStorageUsage(db.manager);
      expect(Number(after.usedBytes) - Number(before.usedBytes)).toBe(Buffer.byteLength('tag-value', 'utf8'));
      expect(Number(after.usedRows)).toBe(Number(before.usedRows));

      const [trigger] = await db.query(`SELECT sql FROM sqlite_master WHERE type='trigger' AND name='lilka_budget_terminal_owner_insert'`);
      expect(String(trigger?.sql)).toContain('"extraTag"');
    } finally {
      await db.destroy();
    }
  });

  it('fails closed with DIAGNOSTIC_STORAGE_SCHEMA_CHANGED on destructive drift or malformed columnSignature', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-diagnostic-fail-closed-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'lilka.db');

    const db = await new DataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: true,
      entities: [ExecutionTraceEntity, ExecutionModelCallEntity, TraceEventEntity, ResponsePartBatchEntity],
    }).initialize();
    try {
      await migrateDiagnosticStorageBudget(db);
      const [original] = await db.query(`SELECT columnSignature FROM diagnostic_storage_accounted_table WHERE tableName='execution_model_call_entity'`);
      const parsed = JSON.parse(original.columnSignature) as { columns: string[]; fixed: string[] };

      // Simulate a previously accounted column missing from the table (destructive drift)
      const withDroppedColumn = JSON.stringify({ columns: [...parsed.columns, 'removedLegacyCol'], fixed: parsed.fixed });
      await db.query(`UPDATE diagnostic_storage_accounted_table SET columnSignature=? WHERE tableName='execution_model_call_entity'`, [withDroppedColumn]);
      await expect(migrateDiagnosticStorageBudget(db)).rejects.toThrow('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED');

      // Simulate corrupted metadata
      await db.query(`UPDATE diagnostic_storage_accounted_table SET columnSignature='not-json' WHERE tableName='execution_model_call_entity'`);
      await expect(migrateDiagnosticStorageBudget(db)).rejects.toThrow('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED');
    } finally {
      await db.destroy();
    }
  });
});
