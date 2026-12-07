import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { diagnosticStorageUsage, migrateDiagnosticStorageBudget } from '@/server/lilka/messages/journal/application/services/diagnostic-storage-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const root = path.join(process.env.LILKA_DATA_DIR, `diagnostic-quota-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const file = path.join(root, 'quota.db'),
    db = await new DataSource({ type: 'sqlite', database: file }).initialize();
  for (const sql of [
    'CREATE TABLE execution_trace_entity(id TEXT PRIMARY KEY,metadata TEXT,status TEXT)',
    'CREATE TABLE execution_model_call_entity(id TEXT PRIMARY KEY,executionId TEXT,usage TEXT,status TEXT)',
    'CREATE TABLE trace_event_entity(id TEXT PRIMARY KEY,traceId TEXT,modelCallId TEXT,type TEXT,payload TEXT,redactionMetadata TEXT,sourceReference TEXT)',
    'CREATE TABLE response_part_batch_entity(id TEXT PRIMARY KEY,body TEXT)',
  ])
    await db.query(sql);
  await migrateDiagnosticStorageBudget(db, { bytes: 30000, rows: 50 });
  await db.query("INSERT INTO execution_trace_entity VALUES('trace',NULL,'running')");
  await db.query("INSERT INTO execution_model_call_entity VALUES('model','trace',NULL,'streaming')");
  await db.query("INSERT INTO response_part_batch_entity VALUES('prefix','confirmed-prefix')");
  return { db, file };
}
async function usage(db: DataSource) {
  return diagnosticStorageUsage(db.manager);
}
test('A04 logical quota full preserves committed prefix and pre-reserved unique cancellation controls', async () => {
  const { db } = await fixture();
  try {
    const before = await usage(db);
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes,maxRows=usedRows WHERE id=1');
    await expect(db.query("INSERT INTO response_part_batch_entity VALUES('overflow','new-effect')")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await db.query("UPDATE execution_model_call_entity SET status='cancelled' WHERE id='model'");
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('model-terminal','trace','model','model.response.cancelled','{}',NULL)",
    );
    await db.query("UPDATE execution_trace_entity SET status='cancelled' WHERE id='trace'");
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('trace-terminal','trace',NULL,'execution.cancelled','{}',NULL)",
    );
    expect((await db.query("SELECT body FROM response_part_batch_entity WHERE id='prefix'"))[0].body).toBe('confirmed-prefix');
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    expect((await usage(db)).usedRows).toBe(before.usedRows);
    await expect(
      db.query(
        "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('second','trace',NULL,'execution.failed','{}',NULL)",
      ),
    ).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    await expect(
      db.query(
        "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('fake','foreign',NULL,'execution.failed','{}',NULL)",
      ),
    ).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
  } finally {
    await db.destroy();
  }
});
test('A04 failed storage statements and transactions roll back accounting; explicit retry commits once', async () => {
  const { db } = await fixture();
  try {
    const before = await usage(db);
    await db.query(
      "CREATE TRIGGER synthetic_disk_full BEFORE INSERT ON response_part_batch_entity WHEN NEW.id='retry' BEGIN SELECT RAISE(ABORT,'SQLITE_FULL synthetic');END",
    );
    await expect(runSerializedTransaction(db, (manager) => manager.query("INSERT INTO response_part_batch_entity VALUES('retry','retained')"))).rejects.toThrow(
      'SQLITE_FULL',
    );
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await db.query('DROP TRIGGER synthetic_disk_full');
    await runSerializedTransaction(db, (manager) => manager.query("INSERT INTO response_part_batch_entity VALUES('retry','retained')"));
    expect((await db.query("SELECT COUNT(*) AS count FROM response_part_batch_entity WHERE id='retry'"))[0].count).toBe(1);
    const after = await usage(db);
    await expect(
      runSerializedTransaction(db, async (manager) => {
        await manager.query("INSERT INTO response_part_batch_entity VALUES('rolled-back','payload')");
        throw Error('synthetic rollback');
      }),
    ).rejects.toThrow('rollback');
    expect((await usage(db)).usedBytes).toBe(after.usedBytes);
  } finally {
    await db.destroy();
  }
});
test('A04 row cap, positive update, terminal impersonation and migration idempotence fail closed without purging legacy rows', async () => {
  const { db } = await fixture();
  try {
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('ordinary','trace',NULL,'ordinary','{}',NULL)",
    );
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('terminal','trace',NULL,'execution.completed','{}',NULL)",
    );
    await expect(db.query("UPDATE trace_event_entity SET type='execution.failed' WHERE id='ordinary'")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    const before = await usage(db);
    await migrateDiagnosticStorageBudget(db, { bytes: 1, rows: 1 });
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await expect(db.query("UPDATE response_part_batch_entity SET body='more-than-the-confirmed-prefix-length' WHERE id='prefix'")).rejects.toThrow(
      'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED',
    );
    await db.query("UPDATE response_part_batch_entity SET body='x' WHERE id='prefix'");
    await db.query("UPDATE execution_trace_entity SET status='completed' WHERE id='trace'");
    await expect(db.query("INSERT INTO response_part_batch_entity VALUES('row-overflow','')")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    expect((await db.query('SELECT COUNT(*) AS count FROM response_part_batch_entity'))[0].count).toBe(1);
  } finally {
    await db.destroy();
  }
});
test('A04 two real SQLite connections cannot overspend the same remaining logical quota', async () => {
  const { db, file } = await fixture();
  const second = await new DataSource({
    type: 'sqlite',
    database: file,
  }).initialize();
  try {
    const before = await usage(db);
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes+600 WHERE id=1');
    const insert = async (connection: DataSource, id: string) => {
      for (let attempt = 0; attempt < 10; attempt++)
        try {
          return await connection.query('INSERT INTO response_part_batch_entity VALUES(?,?)', [id, 'x'.repeat(300)]);
        } catch (error) {
          if (!String(error).includes('SQLITE_BUSY')) throw error;
          await new Promise((r) => setTimeout(r, 5));
        }
      throw Error('busy deadline');
    };
    const outcomes = await Promise.allSettled([insert(db, 'writer-one'), insert(second, 'writer-two')]);
    expect(outcomes.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((row) => row.status === 'rejected' && String(row.reason).includes('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED'))).toHaveLength(1);
    const after = await usage(db);
    expect(after.usedBytes).toBeGreaterThan(before.usedBytes);
    expect(after.usedBytes).toBeLessThanOrEqual(after.maxBytes);
  } finally {
    await second.destroy();
    await db.destroy();
  }
});
test('A04 actual journal/trace services retire quota-full lifecycles with explicit omitted diagnostics and preserve committed parts', async () => {
  const { ExecutionTraceEntity } = await import('@/server/lilka/messages/journal/domain/entities/execution-trace.entity');
  const { TraceEventEntity } = await import('@/server/lilka/messages/journal/domain/entities/trace-event.entity');
  const { ExecutionModelCallEntity } = await import('@/server/lilka/messages/journal/domain/entities/execution-model-call.entity');
  const { ResponsePartBatchEntity } = await import('@/server/lilka/messages/journal/domain/entities/response-part-batch.entity');
  const { ExecutionJournalService } = await import('@/server/lilka/messages/journal/application/services/execution-journal.service');
  const { ExecutionTraceService } = await import('@/server/lilka/messages/journal/application/services/execution-trace.service');
  const { TraceRedactionService } = await import('@/server/lilka/messages/journal/domain/services/trace-redaction.service');
  const root = path.join(process.env.LILKA_DATA_DIR!, `quota-services-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const db = await new DataSource({
    type: 'sqlite',
    database: path.join(root, 'journal.db'),
    entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    await migrateDiagnosticStorageBudget(db, { bytes: 100000, rows: 100 });
    const absent = {
        findOne: async () => null,
        find: async () => [],
        findBy: async () => [],
        update: async () => undefined,
      },
      logger = { info() {}, debug() {}, warn() {}, error() {} };
    const redaction = new TraceRedactionService();
    const traces = new ExecutionTraceService(
      logger as any,
      db.getRepository(ExecutionTraceEntity),
      db.getRepository(TraceEventEntity),
      absent as any,
      absent as any,
      absent as any,
      absent as any,
      redaction,
      undefined,
      db,
    );
    const journal = new ExecutionJournalService(db.getRepository(ExecutionModelCallEntity), db.getRepository(ResponsePartBatchEntity), traces, redaction, db);
    const trace = await db.getRepository(ExecutionTraceEntity).save({
      projectId: crypto.randomUUID(),
      kind: 'conversation',
      status: 'running',
      schemaVersion: 2,
    });
    const call = await journal.startModelCall({
      executionId: trace.id,
      idempotencyKey: 'quota-real-call',
    });
    await journal.markModelCallSent(call.id);
    await journal.appendPartBatch({
      executionId: trace.id,
      modelCallId: call.id,
      parts: [
        {
          partId: 'confirmed',
          partIndex: 0,
          type: 'text-delta',
          occurredAt: new Date(),
          payload: { type: 'text-delta', text: 'CONFIRMED' },
        },
      ],
    });
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes,maxRows=usedRows WHERE id=1');
    const before = await usage(db);
    const correlatedMessageId = '50000000-0000-4000-8000-000000000001';
    await db.query('UPDATE response_part_batch_entity SET messageId=? WHERE executionId=? AND messageId IS NULL', [correlatedMessageId, trace.id]);
    await db.query('UPDATE trace_event_entity SET messageId=? WHERE traceId=? AND modelCallId IS NOT NULL AND messageId IS NULL', [
      correlatedMessageId,
      trace.id,
    ]);
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    expect((await db.query('SELECT messageId FROM response_part_batch_entity'))[0].messageId).toBe(correlatedMessageId);
    await expect(
      journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: call.id,
        parts: [
          {
            partId: 'rejected',
            partIndex: 1,
            type: 'text-delta',
            occurredAt: new Date(),
            payload: { text: 'OVERFLOW' },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED' });
    await journal.closeModelCall(call.id, 'cancelled', {
      error: 'x'.repeat(10000),
      usage: { raw: 'x'.repeat(10000) },
    });
    await traces.closeExecution(trace.id, 'cancelled', {
      error: 'x'.repeat(10000),
    });
    expect((await db.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: call.id })).status).toBe('cancelled');
    expect((await db.getRepository(ExecutionTraceEntity).findOneByOrFail({ id: trace.id })).status).toBe('cancelled');
    const terminals = await db.query("SELECT payload FROM trace_event_entity WHERE type IN ('execution.cancelled','model.response.cancelled')");
    expect(terminals).toHaveLength(2);
    expect(terminals.every((row: any) => JSON.parse(row.payload).diagnosticStorageOmitted === true)).toBe(true);
    expect((await db.query('SELECT COUNT(*) AS count FROM response_part_batch_entity'))[0].count).toBe(1);
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    const { deleteProjectLocalMetadata } = await import('@/server/lilka/projects/domain/services/project-deletion-policy');
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes+10000,maxRows=usedRows+10 WHERE id=1');
    const foreign = await db.getRepository(ExecutionTraceEntity).save({
      projectId: crypto.randomUUID(),
      kind: 'conversation',
      status: 'completed',
      schemaVersion: 2,
    });
    const beforeDelete = await usage(db);
    await expect(
      runSerializedTransaction(db, async (manager) => {
        await deleteProjectLocalMetadata(manager, trace.projectId!);
        throw Error('delete rollback');
      }),
    ).rejects.toThrow('delete rollback');
    expect((await usage(db)).usedBytes).toBe(beforeDelete.usedBytes);
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).not.toBeNull();
    await runSerializedTransaction(db, (manager) => deleteProjectLocalMetadata(manager, trace.projectId!));
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).toBeNull();
    expect(await db.getRepository(ExecutionModelCallEntity).findOneBy({ id: call.id })).toBeNull();
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: foreign.id })).not.toBeNull();
    expect((await db.query('SELECT COUNT(*) AS count FROM trace_event_entity'))[0].count).toBe(0);
    expect((await usage(db)).usedBytes).toBeLessThan(beforeDelete.usedBytes);
  } finally {
    await db.destroy();
  }
});
test('A04 optional diagnostic snapshot bodies added later are accounted exactly once and bounded', async () => {
  const { db } = await fixture();
  try {
    const before = await usage(db);
    await db.query('CREATE TABLE context_snapshot_body_entity(id TEXT PRIMARY KEY,content TEXT)');
    await db.query("INSERT INTO context_snapshot_body_entity VALUES('body','preexisting snapshot')");
    await migrateDiagnosticStorageBudget(db, { bytes: 30000, rows: 50 });
    const after = await usage(db);
    expect(after.usedBytes).toBeGreaterThan(before.usedBytes);
    await migrateDiagnosticStorageBudget(db, { bytes: 30000, rows: 50 });
    expect((await usage(db)).usedBytes).toBe(after.usedBytes);
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes WHERE id=1');
    await expect(db.query("INSERT INTO context_snapshot_body_entity VALUES('new','overflow')")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    expect((await db.query('SELECT content FROM context_snapshot_body_entity'))[0].content).toBe('preexisting snapshot');
  } finally {
    await db.destroy();
  }
});
test('A04 oversized terminal identifiers and fixed controls cannot impersonate reserved bounded control rows', async () => {
  const { db } = await fixture();
  try {
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes WHERE id=1');
    await expect(
      db.query(
        "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata,sourceReference) VALUES('large','trace',NULL,'execution.cancelled','{}',NULL,?)",
        ['x'.repeat(100000)],
      ),
    ).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    await expect(db.query("UPDATE execution_trace_entity SET status=? WHERE id='trace'", ['x'.repeat(1000)])).rejects.toThrow(
      'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED',
    );
    expect((await db.query("SELECT status FROM execution_trace_entity WHERE id='trace'"))[0].status).toBe('running');
  } finally {
    await db.destroy();
  }
});
test('A04 reserved terminal cannot remain as an uncharged orphan after deleting its owner', async () => {
  const { db } = await fixture();
  try {
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('reserved-terminal','trace','model','model.response.cancelled','{}',NULL)",
    );
    const before = await usage(db);
    await expect(db.query("DELETE FROM execution_model_call_entity WHERE id='model'")).rejects.toThrow('DIAGNOSTIC_STORAGE_DEPENDENTS_REMAIN');
    await expect(db.query("DELETE FROM execution_trace_entity WHERE id='trace'")).rejects.toThrow('DIAGNOSTIC_STORAGE_DEPENDENTS_REMAIN');
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await db.query("DELETE FROM trace_event_entity WHERE id='reserved-terminal'");
    await db.query("DELETE FROM execution_model_call_entity WHERE id='model'");
    expect((await usage(db)).usedBytes).toBeLessThan(before.usedBytes);
  } finally {
    await db.destroy();
  }
});

import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { diagnosticStorageUsage, migrateDiagnosticStorageBudget } from '@/server/lilka/messages/journal/application/services/diagnostic-storage-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const root = path.join(process.env.LILKA_DATA_DIR, `diagnostic-quota-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const file = path.join(root, 'quota.db'),
    db = await new DataSource({ type: 'sqlite', database: file }).initialize();
  for (const sql of [
    'CREATE TABLE execution_trace_entity(id TEXT PRIMARY KEY,metadata TEXT,status TEXT)',
    'CREATE TABLE execution_model_call_entity(id TEXT PRIMARY KEY,executionId TEXT,usage TEXT,status TEXT)',
    'CREATE TABLE trace_event_entity(id TEXT PRIMARY KEY,traceId TEXT,modelCallId TEXT,type TEXT,payload TEXT,redactionMetadata TEXT,sourceReference TEXT)',
    'CREATE TABLE response_part_batch_entity(id TEXT PRIMARY KEY,body TEXT)',
  ])
    await db.query(sql);
  await migrateDiagnosticStorageBudget(db, { bytes: 30000, rows: 50 });
  await db.query("INSERT INTO execution_trace_entity VALUES('trace',NULL,'running')");
  await db.query("INSERT INTO execution_model_call_entity VALUES('model','trace',NULL,'streaming')");
  await db.query("INSERT INTO response_part_batch_entity VALUES('prefix','confirmed-prefix')");
  return { db, file };
}
async function usage(db: DataSource) {
  return diagnosticStorageUsage(db.manager);
}
test('A04 logical quota full preserves committed prefix and pre-reserved unique cancellation controls', async () => {
  const { db } = await fixture();
  try {
    const before = await usage(db);
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes,maxRows=usedRows WHERE id=1');
    await expect(db.query("INSERT INTO response_part_batch_entity VALUES('overflow','new-effect')")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await db.query("UPDATE execution_model_call_entity SET status='cancelled' WHERE id='model'");
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('model-terminal','trace','model','model.response.cancelled','{}',NULL)",
    );
    await db.query("UPDATE execution_trace_entity SET status='cancelled' WHERE id='trace'");
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('trace-terminal','trace',NULL,'execution.cancelled','{}',NULL)",
    );
    expect((await db.query("SELECT body FROM response_part_batch_entity WHERE id='prefix'"))[0].body).toBe('confirmed-prefix');
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    expect((await usage(db)).usedRows).toBe(before.usedRows);
    await expect(
      db.query(
        "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('second','trace',NULL,'execution.failed','{}',NULL)",
      ),
    ).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    await expect(
      db.query(
        "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('fake','foreign',NULL,'execution.failed','{}',NULL)",
      ),
    ).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
  } finally {
    await db.destroy();
  }
});
test('A04 failed storage statements and transactions roll back accounting; explicit retry commits once', async () => {
  const { db } = await fixture();
  try {
    const before = await usage(db);
    await db.query(
      "CREATE TRIGGER synthetic_disk_full BEFORE INSERT ON response_part_batch_entity WHEN NEW.id='retry' BEGIN SELECT RAISE(ABORT,'SQLITE_FULL synthetic');END",
    );
    await expect(runSerializedTransaction(db, (manager) => manager.query("INSERT INTO response_part_batch_entity VALUES('retry','retained')"))).rejects.toThrow(
      'SQLITE_FULL',
    );
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await db.query('DROP TRIGGER synthetic_disk_full');
    await runSerializedTransaction(db, (manager) => manager.query("INSERT INTO response_part_batch_entity VALUES('retry','retained')"));
    expect((await db.query("SELECT COUNT(*) AS count FROM response_part_batch_entity WHERE id='retry'"))[0].count).toBe(1);
    const after = await usage(db);
    await expect(
      runSerializedTransaction(db, async (manager) => {
        await manager.query("INSERT INTO response_part_batch_entity VALUES('rolled-back','payload')");
        throw Error('synthetic rollback');
      }),
    ).rejects.toThrow('rollback');
    expect((await usage(db)).usedBytes).toBe(after.usedBytes);
  } finally {
    await db.destroy();
  }
});
test('A04 row cap, positive update, terminal impersonation and migration idempotence fail closed without purging legacy rows', async () => {
  const { db } = await fixture();
  try {
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('ordinary','trace',NULL,'ordinary','{}',NULL)",
    );
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('terminal','trace',NULL,'execution.completed','{}',NULL)",
    );
    await expect(db.query("UPDATE trace_event_entity SET type='execution.failed' WHERE id='ordinary'")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    const before = await usage(db);
    await migrateDiagnosticStorageBudget(db, { bytes: 1, rows: 1 });
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await expect(db.query("UPDATE response_part_batch_entity SET body='more-than-the-confirmed-prefix-length' WHERE id='prefix'")).rejects.toThrow(
      'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED',
    );
    await db.query("UPDATE response_part_batch_entity SET body='x' WHERE id='prefix'");
    await db.query("UPDATE execution_trace_entity SET status='completed' WHERE id='trace'");
    await expect(db.query("INSERT INTO response_part_batch_entity VALUES('row-overflow','')")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    expect((await db.query('SELECT COUNT(*) AS count FROM response_part_batch_entity'))[0].count).toBe(1);
  } finally {
    await db.destroy();
  }
});
test('A04 two real SQLite connections cannot overspend the same remaining logical quota', async () => {
  const { db, file } = await fixture();
  const second = await new DataSource({
    type: 'sqlite',
    database: file,
  }).initialize();
  try {
    const before = await usage(db);
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes+600 WHERE id=1');
    const insert = async (connection: DataSource, id: string) => {
      for (let attempt = 0; attempt < 10; attempt++)
        try {
          return await connection.query('INSERT INTO response_part_batch_entity VALUES(?,?)', [id, 'x'.repeat(300)]);
        } catch (error) {
          if (!String(error).includes('SQLITE_BUSY')) throw error;
          await new Promise((r) => setTimeout(r, 5));
        }
      throw Error('busy deadline');
    };
    const outcomes = await Promise.allSettled([insert(db, 'writer-one'), insert(second, 'writer-two')]);
    expect(outcomes.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((row) => row.status === 'rejected' && String(row.reason).includes('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED'))).toHaveLength(1);
    const after = await usage(db);
    expect(after.usedBytes).toBeGreaterThan(before.usedBytes);
    expect(after.usedBytes).toBeLessThanOrEqual(after.maxBytes);
  } finally {
    await second.destroy();
    await db.destroy();
  }
});
test('A04 actual journal/trace services retire quota-full lifecycles with explicit omitted diagnostics and preserve committed parts', async () => {
  const { ExecutionTraceEntity } = await import('@/server/lilka/messages/journal/domain/entities/execution-trace.entity');
  const { TraceEventEntity } = await import('@/server/lilka/messages/journal/domain/entities/trace-event.entity');
  const { ExecutionModelCallEntity } = await import('@/server/lilka/messages/journal/domain/entities/execution-model-call.entity');
  const { ResponsePartBatchEntity } = await import('@/server/lilka/messages/journal/domain/entities/response-part-batch.entity');
  const { ExecutionJournalService } = await import('@/server/lilka/messages/journal/application/services/execution-journal.service');
  const { ExecutionTraceService } = await import('@/server/lilka/messages/journal/application/services/execution-trace.service');
  const { TraceRedactionService } = await import('@/server/lilka/messages/journal/domain/services/trace-redaction.service');
  const root = path.join(process.env.LILKA_DATA_DIR!, `quota-services-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const db = await new DataSource({
    type: 'sqlite',
    database: path.join(root, 'journal.db'),
    entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    await migrateDiagnosticStorageBudget(db, { bytes: 100000, rows: 100 });
    const absent = {
        findOne: async () => null,
        find: async () => [],
        findBy: async () => [],
        update: async () => undefined,
      },
      logger = { info() {}, debug() {}, warn() {}, error() {} };
    const redaction = new TraceRedactionService();
    const traces = new ExecutionTraceService(
      logger as any,
      db.getRepository(ExecutionTraceEntity),
      db.getRepository(TraceEventEntity),
      absent as any,
      absent as any,
      absent as any,
      absent as any,
      redaction,
      undefined,
      db,
    );
    const journal = new ExecutionJournalService(db.getRepository(ExecutionModelCallEntity), db.getRepository(ResponsePartBatchEntity), traces, redaction, db);
    const trace = await db.getRepository(ExecutionTraceEntity).save({
      projectId: crypto.randomUUID(),
      kind: 'conversation',
      status: 'running',
      schemaVersion: 2,
    });
    const call = await journal.startModelCall({
      executionId: trace.id,
      idempotencyKey: 'quota-real-call',
    });
    await journal.markModelCallSent(call.id);
    await journal.appendPartBatch({
      executionId: trace.id,
      modelCallId: call.id,
      parts: [
        {
          partId: 'confirmed',
          partIndex: 0,
          type: 'text-delta',
          occurredAt: new Date(),
          payload: { type: 'text-delta', text: 'CONFIRMED' },
        },
      ],
    });
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes,maxRows=usedRows WHERE id=1');
    const before = await usage(db);
    const correlatedMessageId = '50000000-0000-4000-8000-000000000001';
    await db.query('UPDATE response_part_batch_entity SET messageId=? WHERE executionId=? AND messageId IS NULL', [correlatedMessageId, trace.id]);
    await db.query('UPDATE trace_event_entity SET messageId=? WHERE traceId=? AND modelCallId IS NOT NULL AND messageId IS NULL', [
      correlatedMessageId,
      trace.id,
    ]);
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    expect((await db.query('SELECT messageId FROM response_part_batch_entity'))[0].messageId).toBe(correlatedMessageId);
    await expect(
      journal.appendPartBatch({
        executionId: trace.id,
        modelCallId: call.id,
        parts: [
          {
            partId: 'rejected',
            partIndex: 1,
            type: 'text-delta',
            occurredAt: new Date(),
            payload: { text: 'OVERFLOW' },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED' });
    await journal.closeModelCall(call.id, 'cancelled', {
      error: 'x'.repeat(10000),
      usage: { raw: 'x'.repeat(10000) },
    });
    await traces.closeExecution(trace.id, 'cancelled', {
      error: 'x'.repeat(10000),
    });
    expect((await db.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: call.id })).status).toBe('cancelled');
    expect((await db.getRepository(ExecutionTraceEntity).findOneByOrFail({ id: trace.id })).status).toBe('cancelled');
    const terminals = await db.query("SELECT payload FROM trace_event_entity WHERE type IN ('execution.cancelled','model.response.cancelled')");
    expect(terminals).toHaveLength(2);
    expect(terminals.every((row: any) => JSON.parse(row.payload).diagnosticStorageOmitted === true)).toBe(true);
    expect((await db.query('SELECT COUNT(*) AS count FROM response_part_batch_entity'))[0].count).toBe(1);
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    const { deleteProjectLocalMetadata } = await import('@/server/lilka/projects/domain/services/project-deletion-policy');
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes+10000,maxRows=usedRows+10 WHERE id=1');
    const foreign = await db.getRepository(ExecutionTraceEntity).save({
      projectId: crypto.randomUUID(),
      kind: 'conversation',
      status: 'completed',
      schemaVersion: 2,
    });
    const beforeDelete = await usage(db);
    await expect(
      runSerializedTransaction(db, async (manager) => {
        await deleteProjectLocalMetadata(manager, trace.projectId!);
        throw Error('delete rollback');
      }),
    ).rejects.toThrow('delete rollback');
    expect((await usage(db)).usedBytes).toBe(beforeDelete.usedBytes);
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).not.toBeNull();
    await runSerializedTransaction(db, (manager) => deleteProjectLocalMetadata(manager, trace.projectId!));
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).toBeNull();
    expect(await db.getRepository(ExecutionModelCallEntity).findOneBy({ id: call.id })).toBeNull();
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: foreign.id })).not.toBeNull();
    expect((await db.query('SELECT COUNT(*) AS count FROM trace_event_entity'))[0].count).toBe(0);
    expect((await usage(db)).usedBytes).toBeLessThan(beforeDelete.usedBytes);
  } finally {
    await db.destroy();
  }
});
test('A04 optional diagnostic snapshot bodies added later are accounted exactly once and bounded', async () => {
  const { db } = await fixture();
  try {
    const before = await usage(db);
    await db.query('CREATE TABLE context_snapshot_body_entity(id TEXT PRIMARY KEY,content TEXT)');
    await db.query("INSERT INTO context_snapshot_body_entity VALUES('body','preexisting snapshot')");
    await migrateDiagnosticStorageBudget(db, { bytes: 30000, rows: 50 });
    const after = await usage(db);
    expect(after.usedBytes).toBeGreaterThan(before.usedBytes);
    await migrateDiagnosticStorageBudget(db, { bytes: 30000, rows: 50 });
    expect((await usage(db)).usedBytes).toBe(after.usedBytes);
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes WHERE id=1');
    await expect(db.query("INSERT INTO context_snapshot_body_entity VALUES('new','overflow')")).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    expect((await db.query('SELECT content FROM context_snapshot_body_entity'))[0].content).toBe('preexisting snapshot');
  } finally {
    await db.destroy();
  }
});
test('A04 oversized terminal identifiers and fixed controls cannot impersonate reserved bounded control rows', async () => {
  const { db } = await fixture();
  try {
    await db.query('UPDATE diagnostic_storage_budget SET maxBytes=usedBytes WHERE id=1');
    await expect(
      db.query(
        "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata,sourceReference) VALUES('large','trace',NULL,'execution.cancelled','{}',NULL,?)",
        ['x'.repeat(100000)],
      ),
    ).rejects.toThrow('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED');
    await expect(db.query("UPDATE execution_trace_entity SET status=? WHERE id='trace'", ['x'.repeat(1000)])).rejects.toThrow(
      'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED',
    );
    expect((await db.query("SELECT status FROM execution_trace_entity WHERE id='trace'"))[0].status).toBe('running');
  } finally {
    await db.destroy();
  }
});
test('A04 reserved terminal cannot remain as an uncharged orphan after deleting its owner', async () => {
  const { db } = await fixture();
  try {
    await db.query(
      "INSERT INTO trace_event_entity(id,traceId,modelCallId,type,payload,redactionMetadata) VALUES('reserved-terminal','trace','model','model.response.cancelled','{}',NULL)",
    );
    const before = await usage(db);
    await expect(db.query("DELETE FROM execution_model_call_entity WHERE id='model'")).rejects.toThrow('DIAGNOSTIC_STORAGE_DEPENDENTS_REMAIN');
    await expect(db.query("DELETE FROM execution_trace_entity WHERE id='trace'")).rejects.toThrow('DIAGNOSTIC_STORAGE_DEPENDENTS_REMAIN');
    expect((await usage(db)).usedBytes).toBe(before.usedBytes);
    await db.query("DELETE FROM trace_event_entity WHERE id='reserved-terminal'");
    await db.query("DELETE FROM execution_model_call_entity WHERE id='model'");
    expect((await usage(db)).usedBytes).toBeLessThan(before.usedBytes);
  } finally {
    await db.destroy();
  }
});

test('migration005 refuses unsafe total arithmetic before changing the ledger or its signature', async () => {
  const { db } = await fixture();
  try {
    await addCanonicalColumns(db);
    await db.query("UPDATE response_part_batch_entity SET canonicalBody='X',canonicalDigest='Y',canonicalByteLength=1 WHERE id='prefix'");
    await db.query('UPDATE diagnostic_storage_budget SET usedBytes=?,maxBytes=? WHERE id=1', [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]);
    const before = await usage(db),
      [signature] = await db.query("SELECT columnSignature FROM diagnostic_storage_accounted_table WHERE tableName='response_part_batch_entity'");
    await expect(reconcileCanonicalTranscriptBudget(db)).rejects.toThrow('DIAGNOSTIC_STORAGE_COUNTER_INVALID');
    expect(await usage(db)).toEqual(before);
    expect((await db.query("SELECT columnSignature FROM diagnostic_storage_accounted_table WHERE tableName='response_part_batch_entity'"))[0]).toEqual(
      signature,
    );
  } finally {
    await db.destroy();
  }
});
