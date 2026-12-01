import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';
import { purgeHistoryTaskCheckpoints } from '@/server/lilka/memories/domain/services/history-task-checkpoint-purge';
import { purgeHistoryTaskEvents } from '@/server/lilka/memories/domain/services/history-task-event-purge';
import { purgeHistoryTaskResponses } from '@/server/lilka/memories/domain/services/history-task-response-purge';
import { purgeHistoryTaskSnapshots } from '@/server/lilka/memories/domain/services/history-task-snapshot-purge';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-pointer.entity';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('invalidates only revoked terminal task checkpoints and removes their active pointers atomically', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [
      ContextCheckpointEntity,
      ContextCheckpointPointerEntity,
      ContextSnapshotEntity,
      ContextSnapshotBodyEntity,
      HistoryDeletionEntity,
      ResponsePartBatchEntity,
      TraceEventEntity,
      ExecutionModelCallEntity,
    ],
  }).initialize();
  try {
    await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
    await db.query(
      'CREATE TABLE task_entity (id TEXT, status TEXT, executionRunnerId TEXT, triggerExecution TEXT, input TEXT, output TEXT, attachments TEXT, context TEXT, agentFinalReport TEXT, stepExecutions TEXT, terminalOutcome TEXT)',
    );
    await db.query('CREATE TABLE execution_trace_entity (id TEXT, taskId TEXT)');
    await db.query(`CREATE TABLE message_entity (id TEXT, taskId TEXT, content TEXT, input TEXT, output TEXT,
      streamParts TEXT, providerMetadata TEXT, providerOptions TEXT, usage TEXT, finishReason TEXT,
      contextExcluded INTEGER, contextExclusionReason TEXT, contextExcludedAt TEXT)`);
    const principalId = randomUUID(),
      operationId = randomUUID(),
      batchId = randomUUID(),
      taskId = randomUUID(),
      traceId = randomUUID();
    const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
    await db
      .getRepository(HistoryDeletionEntity)
      .save({ id: operationId, principalId, requestKey: 'fixture', batchIds: [batchId], sourceIds: [], chronicleIds: [], providerOperations: [] });
    await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
    await db.query('INSERT INTO task_entity (id, status, executionRunnerId, triggerExecution, input) VALUES (?,?,?,?,?)', [
      taskId,
      'completed',
      null,
      JSON.stringify({ curation: authority }),
      'private task input',
    ]);
    await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [traceId, taskId]);
    const modelCall = await db.getRepository(ExecutionModelCallEntity).save({
      executionId: traceId,
      idempotencyKey: 'private-model-usage',
      preparedAt: new Date(),
      status: 'completed',
      usage: { arbitrary: 'PRIVATE_MODEL_METADATA' },
    });
    const checkpoints = db.getRepository(ContextCheckpointEntity),
      pointers = db.getRepository(ContextCheckpointPointerEntity);
    const base = {
      ownerType: 'execution' as const,
      ownerId: traceId,
      version: 1,
      idempotencyKey: 'fixture',
      status: 'completed' as const,
      reason: 'private reason',
      summary: 'private summary',
      modelMetadata: { private: 'metadata' },
      contextSnapshotId: randomUUID(),
    };
    const checkpoint = await checkpoints.save(base);
    const foreign = await checkpoints.save({ ...base, id: randomUUID(), ownerId: randomUUID(), contextSnapshotId: randomUUID() });
    const digest = 'b'.repeat(64);
    await db.getRepository(ContextSnapshotBodyEntity).save({ digest, content: 'private snapshot body', byteLength: 21 });
    await db
      .getRepository(ContextSnapshotEntity)
      .save({ id: checkpoint.contextSnapshotId!, taskId, traceId, context: null, bodyDigest: digest, byteLength: 21 } as any);
    const purgeSnapshots = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId));
    expect((await purgeSnapshots()).purged).toBe(0);
    await pointers.save({ ownerKey: `execution:${traceId}`, ownerType: 'execution', ownerId: traceId, activeCheckpointId: checkpoint.id, activeVersion: 1 });
    const purge = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskCheckpoints(manager, operationId, principalId));
    await expect(purgeHistoryTaskCheckpoints(db.manager, operationId, principalId)).rejects.toThrow('transaction');
    await db.query("UPDATE task_entity SET executionRunnerId = 'active'");
    expect((await purge()).purged).toBe(0);
    await db.query('UPDATE task_entity SET executionRunnerId = NULL');
    await expect(
      runSerializedTransaction(db, async (manager) => {
        await purgeHistoryTaskCheckpoints(manager, operationId, principalId);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect((await checkpoints.findOneByOrFail({ id: checkpoint.id })).summary).toBe('private summary');
    expect(await pointers.count()).toBe(1);
    expect((await purge()).purged).toBe(1);
    const cleared = await checkpoints.findOneByOrFail({ id: checkpoint.id });
    expect(cleared.summary).toBeNull();
    expect(cleared.modelMetadata).toBeNull();
    expect(cleared.contextSnapshotId).toBeNull();
    expect(cleared.status).toBe('failed');
    expect(await pointers.count()).toBe(0);
    expect((await checkpoints.findOneByOrFail({ id: foreign.id })).summary).toBe('private summary');
    expect((await purge()).purged).toBe(0);
    expect((await purgeSnapshots()).purged).toBe(1);
    expect(await db.getRepository(ContextSnapshotBodyEntity).count()).toBe(0);
    expect((await purgeSnapshots()).purged).toBe(0);
    for (let version = 2; version <= 102; version++) {
      await checkpoints.save({ ...base, id: randomUUID(), version, idempotencyKey: `page-${version}`, contextSnapshotId: null });
    }
    const firstPage = await purge();
    expect(firstPage.purged).toBe(100);
    expect(firstPage.hasMoreCheckpoints).toBe(true);
    const lastPage = await purge();
    expect(lastPage.purged).toBe(1);
    expect(lastPage.hasMoreCheckpoints).toBe(false);
    await checkpoints.save({ ...base, id: randomUUID(), version: 103, idempotencyKey: 'durable-stage', contextSnapshotId: null });
    const service = new HistoryDeletionService(db, { principal: async () => principalId } as any, {} as any);
    await db.query('INSERT INTO message_entity (id, taskId, content) VALUES (?,?,?)', [randomUUID(), taskId, JSON.stringify('private durable message')]);
    await db.getRepository(HistoryDeletionEntity).update(operationId, {
      executionCleanup: {
        version: 1,
        state: 'snapshots-processed',
        afterTaskId: randomUUID(),
        checkpointsPurged: 5,
        snapshotsPurged: 2,
      },
    });
    let principalReads = 0;
    const otherAccount = new HistoryDeletionService(db, { principal: async () => '00000000-0000-4000-8000-000000000099' } as any, {} as any);
    await expect(otherAccount.advanceExecutionCleanup(operationId)).rejects.toThrow();
    const changedAccount = new HistoryDeletionService(db, { principal: async () => (++principalReads === 1 ? principalId : randomUUID()) } as any, {} as any);
    await expect(changedAccount.advanceExecutionCleanup(operationId)).rejects.toThrow('account changed');
    expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [taskId]))[0].input).toBe('private task input');
    expect((await db.query('SELECT content FROM message_entity WHERE taskId = ?', [taskId]))[0].content).toContain('private durable message');
    expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: operationId })).executionCleanup?.version).toBe(1);
    expect((await checkpoints.findOneByOrFail({ ownerId: traceId, version: 103 })).summary).toBe('private summary');
    const advanced = await service.advanceExecutionCleanup(operationId);
    expect(advanced.executionCleanup?.checkpointsPurged).toBe(6);
    expect(advanced.executionCleanup?.messagesPurged).toBe(1);
    expect(advanced.executionCleanup?.state).toBe('tasks-processed');
    expect(advanced.executionCleanup?.tasksPurged).toBe(1);
    expect(advanced.executionCleanup?.modelCallsPurged).toBe(1);
    expect((await db.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: modelCall.id })).usage).toBeNull();
    expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [taskId]))[0].input).toBe('');
    const restarted = new HistoryDeletionService(db, { principal: async () => principalId } as any, {} as any);
    expect((await restarted.advanceExecutionCleanup(operationId)).executionCleanup).toEqual(advanced.executionCleanup);
    expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: operationId })).state).toBe('pending');
    const responses = db.getRepository(ResponsePartBatchEntity);
    const response = await responses.save({
      executionId: traceId,
      modelCallId: randomUUID(),
      partIndexStart: 0,
      partIndexEnd: 0,
      partCount: 1,
      byteLength: 20,
      digest: 'original-digest',
      firstOccurredAt: new Date(),
      lastOccurredAt: new Date(),
      body: 'private response',
    });
    const unrelated = await responses.save({ ...response, id: randomUUID(), executionId: randomUUID(), modelCallId: randomUUID() });
    const cleanResponses = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskResponses(manager, operationId, principalId));
    expect((await cleanResponses()).purged).toBe(1);
    const removed = await responses.findOneByOrFail({ id: response.id });
    expect(removed.body).toBeNull();
    expect(removed.purged).toBe(true);
    expect(removed.digest).toBe('original-digest');
    expect((await responses.findOneByOrFail({ id: unrelated.id })).body).toBe('private response');
    expect((await cleanResponses()).purged).toBe(0);
    await responses.save({ ...response, id: randomUUID(), modelCallId: randomUUID(), body: 'worker response' });
    await db.getRepository(HistoryDeletionEntity).update(operationId, {
      executionCleanup: {
        version: 2,
        state: 'messages-processed',
        afterTaskId: randomUUID(),
        checkpointsPurged: 6,
        snapshotsPurged: 2,
        messagesPurged: 1,
      },
    });
    expect((await restarted.advanceExecutionCleanup(operationId)).executionCleanup?.responsesPurged).toBe(1);
    const events = db.getRepository(TraceEventEntity);
    const event = await events.save({
      traceId,
      sequence: 1,
      type: 'tool.result',
      occurredAt: new Date(),
      payload: { text: 'private event' },
      redactionMetadata: { text: 'private diagnostic' },
    });
    const foreignEvent = await events.save({ ...event, id: randomUUID(), traceId: randomUUID() });
    const cleanEvents = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskEvents(manager, operationId, principalId));
    expect((await cleanEvents()).purged).toBe(1);
    const clearedEvent = await events.findOneByOrFail({ id: event.id });
    expect(clearedEvent.payload).toEqual({ purged: true, reason: 'history-source-deletion' });
    expect(clearedEvent.redactionMetadata).toBeNull();
    expect(clearedEvent.sequence).toBe(1);
    expect((await events.findOneByOrFail({ id: foreignEvent.id })).payload).toEqual({ text: 'private event' });
    expect((await cleanEvents()).purged).toBe(0);
    await events.save({ ...event, id: randomUUID(), sequence: 2, payload: { private: 'worker event' } });
    await db.getRepository(HistoryDeletionEntity).update(operationId, {
      executionCleanup: {
        version: 3,
        state: 'responses-processed',
        afterTaskId: randomUUID(),
        checkpointsPurged: 6,
        snapshotsPurged: 2,
        messagesPurged: 1,
        responsesPurged: 1,
      },
    });
    expect((await restarted.advanceExecutionCleanup(operationId)).executionCleanup?.eventsPurged).toBe(1);
    for (let index = 0; index < 101; index++) {
      await db.query('INSERT INTO message_entity (id, taskId, content) VALUES (?,?,?)', [randomUUID(), taskId, JSON.stringify('bounded private message')]);
    }
    const deletionRepo = db.getRepository(HistoryDeletionEntity);
    const prior = (await deletionRepo.findOneByOrFail({ id: operationId })).executionCleanup!;
    await deletionRepo.update(operationId, { executionCleanup: { ...prior, state: 'pending', afterTaskId: '' } });
    const first = (await restarted.advanceExecutionCleanup(operationId)).executionCleanup!;
    expect(first.state).toBe('pending');
    expect(first.afterTaskId).toBe('');
    expect(first.messagesPurged).toBe((prior.messagesPurged ?? 0) + 100);
    const freshService = new HistoryDeletionService(db, { principal: async () => principalId } as any, {} as any);
    const final = (await freshService.advanceExecutionCleanup(operationId)).executionCleanup!;
    expect(final.state).toBe('tasks-processed');
    expect(final.messagesPurged).toBe((prior.messagesPurged ?? 0) + 101);
    expect((await freshService.advanceExecutionCleanup(operationId)).executionCleanup).toEqual(final);
    const pageIds: string[] = [];
    for (let index = 1; index <= 101; index++) {
      const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
      pageIds.push(id);
      await db.query('INSERT INTO task_entity (id, status, executionRunnerId, triggerExecution, input) VALUES (?,?,?,?,?)', [
        id,
        index === 1 ? 'running' : 'completed',
        index === 1 ? 'active' : null,
        JSON.stringify({ curation: authority }),
        'page private input',
      ]);
    }
    await deletionRepo.update(operationId, { executionCleanup: { ...final, state: 'pending', afterTaskId: '' } });
    const waitingPage = (await freshService.advanceExecutionCleanup(operationId)).executionCleanup!;
    expect(waitingPage.state).toBe('pending');
    expect(waitingPage.afterTaskId).not.toBe('');
    const laterPage = (await freshService.advanceExecutionCleanup(operationId)).executionCleanup!;
    expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [pageIds[100]]))[0].input).toBe('');
    expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [pageIds[0]]))[0].input).toBe('page private input');
    expect(laterPage.state).toBe('waiting');
    expect(laterPage.afterTaskId).toBe('');
    await db.query("UPDATE task_entity SET status = 'completed', executionRunnerId = NULL WHERE id = ?", [pageIds[0]]);
    await freshService.advanceExecutionCleanup(operationId);
    expect((await freshService.advanceExecutionCleanup(operationId)).executionCleanup?.state).toBe('tasks-processed');
  } finally {
    await db.destroy();
  }
});
