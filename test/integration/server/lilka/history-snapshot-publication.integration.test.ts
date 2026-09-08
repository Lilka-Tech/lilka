import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint-pointer.entity';
import { ContextCheckpointSourceEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint-source.entity';
import { ContextSnapshotEntity } from '@/server/lilka/execution-traces/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/execution-traces/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/execution-traces/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('publishes snapshot bodies and their references atomically', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [
      ContextSnapshotEntity,
      ContextSnapshotBodyEntity,
      ExecutionTraceEntity,
      TraceEventEntity,
      ExecutionModelCallEntity,
      ResponsePartBatchEntity,
      ContextCheckpointEntity,
      ContextCheckpointPointerEntity,
      ContextCheckpointSourceEntity,
    ],
  }).initialize();
  try {
    const snapshots = db.getRepository(ContextSnapshotEntity),
      bodies = db.getRepository(ContextSnapshotBodyEntity);
    const service = new ExecutionTraceService(
      {} as any,
      {} as any,
      {} as any,
      snapshots,
      {} as any,
      {} as any,
      {} as any,
      { sanitizeExactRecord: (value: unknown) => value, sanitizeWithMetadata: (value: unknown) => ({ value, metadata: {} }) } as any,
      bodies,
      db,
    );
    service.appendEvent = async () => null as any;
    const capture = () => (service as any).captureContextSnapshot({ id: randomUUID() }, { context: { text: 'x'.repeat(140 * 1024) } });
    await db.query("CREATE TRIGGER fail_snapshot BEFORE INSERT ON context_snapshot_entity BEGIN SELECT RAISE(ABORT, 'fixture snapshot failure'); END");
    await expect(capture()).rejects.toThrow('fixture snapshot failure');
    expect(await snapshots.count()).toBe(0);
    expect(await bodies.count()).toBe(0);
    await db.query('DROP TRIGGER fail_snapshot');
    const snapshot = await capture();
    expect(await snapshots.count()).toBe(1);
    expect(await bodies.count()).toBe(1);
    expect((await bodies.findOneByOrFail({ digest: snapshot.bodyDigest })).content).toContain('xxx');
    await db.query('CREATE TABLE task_entity (id TEXT, triggerExecution TEXT)');
    await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
    const taskId = randomUUID(),
      batchId = randomUUID(),
      principalId = randomUUID();
    const authority = { batchId, principalId, target: { type: 'user', id: principalId } };
    await db.query('INSERT INTO task_entity VALUES (?,?)', [taskId, JSON.stringify({ curation: authority })]);
    await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
    (service as any).tasks = { manager: db.manager };
    const lateCapture = () => (service as any).captureContextSnapshot({ id: randomUUID() }, { taskId, context: { text: 'late'.repeat(40000) } });
    await expect(lateCapture()).rejects.toThrow('revoked');
    expect(await snapshots.count()).toBe(1);
    expect(await bodies.count()).toBe(1);
    await db.query('UPDATE curation_batch_entity SET state = ?', ['running']);
    await lateCapture();
    expect(await snapshots.count()).toBe(2);
    expect(await bodies.count()).toBe(2);
    const trace = await db.getRepository(ExecutionTraceEntity).save({ projectId: principalId, taskId });
    const append = (key: string) =>
      runSerializedTransaction(db, (manager) =>
        service.appendExecutionEventWithManager(manager, trace.id, { type: 'tool.result', idempotencyKey: key, payload: { text: 'synthetic private result' } }),
      );
    await append('original');
    expect(await db.getRepository(TraceEventEntity).count()).toBe(1);
    const batches = db.getRepository(ResponsePartBatchEntity);
    const journal = new ExecutionJournalService(
      db.getRepository(ExecutionModelCallEntity),
      batches,
      service,
      { sanitizeRecord: (value: unknown) => value } as any,
      db,
    );
    const modelCallId = randomUUID(),
      occurredAt = new Date();
    const response = {
      executionId: trace.id,
      modelCallId,
      parts: [{ partIndex: 0, type: 'text-delta', occurredAt, payload: { text: 'private synthetic response' } }],
    };
    await expect(journal.appendPartBatch(response)).rejects.toThrow('Model call does not belong to execution');
    // No model call was supplied: this setup does not itself write a batch.
    expect(await batches.count()).toBe(0);
    const checkpoints = new ContextCheckpointService(
      { warn() {} } as any,
      db,
      db.getRepository(ContextCheckpointEntity),
      db.getRepository(ContextCheckpointPointerEntity),
      {} as any,
    );
    const checkpointInput = {
      ownerType: 'execution' as const,
      ownerId: trace.id,
      idempotencyKey: 'original',
      reason: 'fixture',
      sourceReferences: [],
      summary: 'private synthetic summary',
    };
    await checkpoints.append(checkpointInput);
    await db.query('UPDATE curation_batch_entity SET state = ?', ['cancelled']);
    await expect(append('late')).rejects.toThrow('revoked');
    await expect(append('original')).rejects.toThrow('revoked');
    await expect(checkpoints.append(checkpointInput)).rejects.toThrow('revoked');
    await expect(checkpoints.append({ ...checkpointInput, idempotencyKey: 'late' })).rejects.toThrow('revoked');
    expect(await db.getRepository(ContextCheckpointEntity).count()).toBe(1);
    await expect(journal.appendPartBatch(response)).rejects.toThrow('revoked');
    await batches.save({
      executionId: trace.id,
      modelCallId,
      partIndexStart: 0,
      partIndexEnd: 0,
      partCount: 1,
      byteLength: 1,
      digest: 'fixture',
      body: 'private prior response',
      firstOccurredAt: occurredAt,
      lastOccurredAt: occurredAt,
    });
    await expect(journal.appendPartBatch(response)).rejects.toThrow('revoked');
    expect(await batches.count()).toBe(1);
    expect(await db.getRepository(TraceEventEntity).count()).toBe(1);
  } finally {
    await db.destroy();
  }
});
