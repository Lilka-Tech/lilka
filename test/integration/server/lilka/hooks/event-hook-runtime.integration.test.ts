import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { StableAgentLifecycle } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const logger = { info() {}, debug() {}, warn() {}, error() {} } as any;

describe('event Hook runtime', () => {
  let db: DataSource;
  beforeAll(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  });
  afterAll(async () => {
    await db.destroy();
  });

  it('fires an event trigger through persisted condition, Action, task dispatch and trace provenance', async () => {
    const projectId = randomUUID();
    const userId = randomUUID();
    const agentId = randomUUID();
    const actionId = randomUUID();
    const skippedActionId = randomUUID();
    const trigger = await db.getRepository(TriggerEntity).save(
      db.getRepository(TriggerEntity).create({
        projectId,
        agentId,
        agencyId: null,
        type: TriggerType.CONVERSATION_END,
        name: 'event action',
        cronExpression: null,
        isActive: true,
      }),
    );
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'project',
        ownerId: projectId,
        event: 'session_start',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
        condition: { op: 'eq', path: 'trigger.kind', value: 'event' },
      },
      [
        {
          id: actionId,
          kind: 'transform',
          enabled: true,
          order: 0,
          condition: null,
          config: {
            id: actionId,
            kind: 'transform',
            enabled: true,
            order: 0,
            condition: null,
            transform: { type: 'transform', id: 'event-test' },
            config: {},
          },
          failurePolicy: { kind: 'stop' },
          revision: 1,
        },
      ],
    );
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'project',
        ownerId: projectId,
        event: 'session_start',
        resolution: 'compose',
        enabled: true,
        order: 1,
        revision: 1,
        condition: null,
      },
      [
        {
          id: skippedActionId,
          kind: 'transform',
          enabled: true,
          order: 0,
          condition: { op: 'eq', path: 'trigger.kind', value: 'conversation' },
          config: {
            id: skippedActionId,
            kind: 'transform',
            enabled: true,
            order: 0,
            condition: { op: 'eq', path: 'trigger.kind', value: 'conversation' },
            transform: { type: 'transform', id: 'must-skip' },
            config: {},
          },
          failurePolicy: { kind: 'stop' },
          revision: 1,
        },
      ],
    );
    const persisted = db.getRepository(TraceEventEntity);
    const writer = new HookLifecycleTraceWriter(db, {
      closeExecution: async (traceId: string, status: ExecutionTraceEntity['status']) => {
        await db.getRepository(ExecutionTraceEntity).update(traceId, { status, completedAt: new Date() });
      },
      appendExecutionEvent: async (traceId: string, input: Record<string, unknown>) => {
        await persisted.save(
          persisted.create({
            traceId,
            sequence: (await persisted.countBy({ traceId })) + 1,
            type: String(input.type),
            source: String(input.source),
            status: String(input.status),
            idempotencyKey: String(input.idempotencyKey),
            payload: input.payload as Record<string, unknown>,
            occurredAt: new Date(),
          }),
        );
      },
    } as unknown as ExecutionTraceService);
    const executed: string[] = [];
    const sink = new ScopedLifecycleSink(
      db,
      async () => userId,
      async (action) => {
        executed.push(action.id);
        return { effects: [{ type: 'run.metadata.patch' as const, patch: [{ op: 'add' as const, path: '/event', value: true }] }] };
      },
      (runtime, boundary) => writer.record(runtime, boundary),
      (boundary) => writer.flush(boundary),
    );
    const lifecycle = new StableAgentLifecycle(sink);
    const createAgentTask = mock(async () => [{ id: 'event-task' }, null] as const);
    const executeSafely = mock(() => {});
    const event = new FireEventTriggerUseCase(
      logger,
      new TriggerRepository(logger, db.getRepository(TriggerEntity)),
      { createAgentTask, executeSafely } as any,
      { assertRunnable: async () => {} } as any,
      lifecycle,
    );
    await event.execute({ type: TriggerType.CONVERSATION_END, projectId, source: { conversationId: 'source-conversation' } });
    expect(executed).toEqual([actionId]);
    expect(createAgentTask).toHaveBeenCalledTimes(1);
    expect(executeSafely).toHaveBeenCalledWith('event-task');
    expect(createAgentTask.mock.calls[0]?.[2]).toMatchObject({
      projectId,
      triggerExecution: { triggerId: trigger.id, type: TriggerType.CONVERSATION_END, source: { conversationId: 'source-conversation' } },
    });
    const [trace] = await db.getRepository(ExecutionTraceEntity).findBy({ projectId });
    expect(trace?.generationRunId).toBeDefined();
    const events = await persisted.findBy({ traceId: trace!.id });
    expect(events.map((item) => item.type)).toEqual(['hook.action.started', 'hook.action.completed', 'hook.action.skipped']);
    expect(events.find((item) => item.type === 'hook.action.completed')?.payload).toMatchObject({
      actionId,
      event: 'session_start',
      trigger: { kind: 'event', id: trigger.id },
      condition: { matched: true },
      effectTypes: ['run.metadata.patch'],
      sourceScope: 'project',
      executor: 'transform',
      failurePolicy: 'stop',
    });
    expect(events.find((item) => item.type === 'hook.action.skipped')?.payload).toMatchObject({
      actionId: skippedActionId,
      condition: { matched: false },
      trigger: { kind: 'event', id: trigger.id },
    });
  });
});
