import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { purgeHistoryTaskModelCalls } from '@/server/lilka/memories/domain/services/history-task-model-call-purge';

it('bounds model metadata cleanup, rolls back and preserves foreign and active tasks', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ExecutionModelCallEntity], synchronize: true }).initialize();
  try {
    await db.query('CREATE TABLE history_deletion_entity(id TEXT, principalId TEXT, batchIds TEXT)');
    await db.query('CREATE TABLE curation_batch_entity(id TEXT, authority TEXT, state TEXT)');
    await db.query('CREATE TABLE task_entity(id TEXT, status TEXT, executionRunnerId TEXT, triggerExecution TEXT)');
    await db.query('CREATE TABLE execution_trace_entity(id TEXT, taskId TEXT)');
    const principalId = randomUUID(),
      operationId = randomUUID(),
      batchId = randomUUID(),
      taskId = randomUUID(),
      traceId = randomUUID();
    const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
    await db.query('INSERT INTO history_deletion_entity VALUES (?,?,?)', [operationId, principalId, JSON.stringify([batchId])]);
    await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
    await db.query('INSERT INTO task_entity VALUES (?,?,NULL,?)', [taskId, 'completed', JSON.stringify({ curation: authority })]);
    await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [traceId, taskId]);
    const calls = db.getRepository(ExecutionModelCallEntity);
    for (let index = 0; index < 102; index++)
      await calls.save({ executionId: traceId, idempotencyKey: String(index), preparedAt: new Date(), status: 'completed', usage: { private: index } });
    const activeTaskId = randomUUID(),
      activeTraceId = randomUUID();
    await db.query('INSERT INTO task_entity VALUES (?,?,?,?)', [activeTaskId, 'running', 'runner', JSON.stringify({ curation: authority })]);
    await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [activeTraceId, activeTaskId]);
    const active = await calls.save({ executionId: activeTraceId, idempotencyKey: 'active', preparedAt: new Date(), usage: { preserve: true } });
    const foreignTaskId = randomUUID(),
      foreignTraceId = randomUUID();
    await db.query('INSERT INTO task_entity VALUES (?,?,NULL,?)', [
      foreignTaskId,
      'completed',
      JSON.stringify({ curation: { ...authority, principalId: randomUUID() } }),
    ]);
    await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [foreignTraceId, foreignTaskId]);
    const foreign = await calls.save({ executionId: foreignTraceId, idempotencyKey: 'foreign', preparedAt: new Date(), usage: { preserve: true } });
    await expect(purgeHistoryTaskModelCalls(db.manager, operationId, principalId)).rejects.toThrow('transaction');
    expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, randomUUID()))).toEqual({ purged: 0, hasMore: false });
    await expect(
      db.transaction(async (manager) => {
        await purgeHistoryTaskModelCalls(manager, operationId, principalId);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect((await calls.find()).filter((call) => call.usage)).toHaveLength(104);
    expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, principalId))).toEqual({ purged: 100, hasMore: true });
    expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, principalId))).toEqual({ purged: 2, hasMore: false });
    expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, principalId))).toEqual({ purged: 0, hasMore: false });
    expect((await calls.findOneByOrFail({ id: active.id })).usage).toEqual({ preserve: true });
    expect((await calls.findOneByOrFail({ id: foreign.id })).usage).toEqual({ preserve: true });
    expect(await calls.count()).toBe(104);
  } finally {
    await db.destroy();
  }
});
