import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/execution-traces/domain/services/trace-redaction.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';

it('records personal curation under its principal without adopting another task trace', async () => {
  const mapping = new EntitySchema({
    name: 'TaskEntity',
    target: TaskEntity,
    tableName: 'task_entity',
    columns: {
      id: { type: String, primary: true },
      projectId: { type: String, nullable: true },
      userProfileId: { type: String, nullable: true },
      triggerExecution: { type: 'simple-json', nullable: true },
      debugTraceId: { type: String, nullable: true },
      agencyId: { type: String, nullable: true },
      stepId: { type: String, nullable: true },
    },
  });
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [mapping, ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity],
    synchronize: true,
  }).initialize();
  try {
    await db.query('CREATE TABLE curation_batch_entity(id TEXT, authority TEXT, state TEXT)');
    const tasks = db.getRepository(TaskEntity),
      traces = db.getRepository(ExecutionTraceEntity);
    const events = db.getRepository(TraceEventEntity);
    const service = new ExecutionTraceService(
      { warn() {} } as any,
      traces,
      events,
      {} as any,
      {} as any,
      tasks,
      {} as any,
      new TraceRedactionService(),
      undefined,
      db,
    );
    const principalId = randomUUID(),
      batchId = randomUUID(),
      id = randomUUID();
    const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
    await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'running']);
    const foreign = await traces.save({ projectId: null, principalId: randomUUID(), taskId: randomUUID(), status: 'running' });
    await tasks.save({ id, userProfileId: principalId, debugTraceId: foreign.id, triggerExecution: { curation: authority } as any });
    const concurrent = await Promise.all([service.ensureTaskTrace(id), service.ensureTaskTrace(id)]);
    expect(concurrent[0]?.id).toBe(concurrent[1]?.id);
    const created = concurrent[0];
    expect(created?.projectId).toBeNull();
    expect(created?.principalId).toBe(principalId);
    expect(created?.taskId).toBe(id);
    expect(created?.id).not.toBe(foreign.id);
    expect((await service.ensureTaskTrace(id))?.id).toBe(created?.id);
    expect((await tasks.findOneByOrFail({ id })).debugTraceId).toBe(created?.id);
    expect((await service.startTask(id))?.id).toBe(created?.id);
    const event = await service.appendTaskEvent(id, { type: 'curation.test', payload: { synthetic: true }, idempotencyKey: 'test' });
    expect(event?.traceId).toBe(created?.id);
    expect(event?.sequence).toBe(2);
    expect(await events.count()).toBe(2);
    const invalidId = randomUUID();
    await tasks.save({ id: invalidId, userProfileId: randomUUID(), triggerExecution: { curation: authority } as any });
    expect(await service.ensureTaskTrace(invalidId)).toBeNull();
    const ordinaryId = randomUUID();
    await tasks.save({ id: ordinaryId, userProfileId: principalId });
    expect(await service.ensureTaskTrace(ordinaryId)).toBeNull();
    await db.query("UPDATE curation_batch_entity SET state = 'cancelled'");
    const calls = db.getRepository(ExecutionModelCallEntity);
    const call = await calls.save({
      executionId: created!.id,
      idempotencyKey: 'revoked-call',
      preparedAt: new Date(),
      status: 'streaming',
      usage: { diagnostic: 'PRIVATE_OLD_USAGE' },
    });
    const journal = new ExecutionJournalService(calls, {} as any, service, new TraceRedactionService(), db);
    await expect(journal.startModelCall({ executionId: created!.id, idempotencyKey: 'revoked-call' })).rejects.toThrow('revoked');
    await expect(journal.markModelCallSent(call.id)).rejects.toThrow('revoked');
    await expect(journal.correlateMessage(call.id, randomUUID())).rejects.toThrow('revoked');
    expect((await calls.findOneByOrFail({ id: call.id })).status).toBe('streaming');
    await journal.closeModelCall(call.id, 'completed', { usage: { diagnostic: 'PRIVATE_LATE_USAGE' } });
    const closed = await calls.findOneByOrFail({ id: call.id });
    expect(closed.status).toBe('cancelled');
    expect(closed.usage).toBeNull();
    expect(await events.count()).toBe(2);
    await journal.closeModelCall(call.id, 'completed', { usage: { diagnostic: 'PRIVATE_REPLAY' } });
    expect((await calls.findOneByOrFail({ id: call.id })).usage).toBeNull();
    const stale = await calls.save({ executionId: created!.id, idempotencyKey: 'stale-revoked', preparedAt: new Date(), status: 'prepared' });
    expect(await journal.recoverOpenLifecycles(new Date(Date.now() + 60_000))).toBe(1);
    expect((await calls.findOneByOrFail({ id: stale.id })).status).toBe('cancelled');
    expect(await journal.recoverOpenLifecycles(new Date(Date.now() + 60_000))).toBe(0);
    expect(await events.count()).toBe(2);
    await expect(service.appendTaskEvent(id, { type: 'curation.test', payload: { private: 'late' } })).rejects.toThrow('revoked');
    expect(await events.count()).toBe(2);
    const revokedId = randomUUID();
    await tasks.save({ id: revokedId, userProfileId: principalId, triggerExecution: { curation: authority } as any });
    await expect(service.ensureTaskTrace(revokedId)).rejects.toThrow('revoked');
    expect(await traces.count()).toBe(2);
    expect((await tasks.findOneByOrFail({ id: revokedId })).debugTraceId).toBeNull();
  } finally {
    await db.destroy();
  }
});
