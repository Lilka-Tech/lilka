import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { mapResponsePartBatchSummary } from '@/server/lilka/messages/journal/domain/services/response-part-batch-summary.helper';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function matches(record: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean {
  return (
    !where ||
    Object.entries(where).every(([key, value]) =>
      value && typeof value === 'object' && '_type' in value && value._type === 'isNull' ? record[key] == null : record[key] === value,
    )
  );
}

function fakeRepository<T extends Record<string, any>>(seed: T[] = []) {
  const rows = [...seed];
  return {
    rows,
    create: (value: Partial<T>) => ({ ...value }) as T,
    save: async (value: T) => {
      const now = new Date();
      const saved = { id: value.id ?? randomUUID(), createdAt: value.createdAt ?? now, updatedAt: now, ...value } as T;
      const index = rows.findIndex((item) => item.id === saved.id);
      if (index >= 0) rows[index] = saved;
      else rows.push(saved);
      return saved;
    },
    update: async (id: string, patch: Partial<T>) => {
      const record = rows.find((item) => item.id === id);
      if (record) Object.assign(record, patch, { updatedAt: new Date() });
    },
    upsert: async (value: T, conflictPaths: string[]) => {
      const existing = rows.find((item) => conflictPaths.every((key) => item[key] === value[key]));
      if (existing) Object.assign(existing, value);
      else rows.push(value);
    },
    findBy: async (where: Record<string, unknown>) =>
      rows.filter((item) =>
        Object.entries(where).every(([key, value]) => {
          if (value && typeof value === 'object' && '_value' in value) return (value as { _value: unknown[] })._value.includes(item[key]);
          return item[key] === value;
        }),
      ),
    findOne: async ({ where, order }: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'> }) => {
      const found = rows.filter((item) => matches(item, where));
      if (order) {
        const [key, direction] = Object.entries(order)[0] ?? [];
        if (key) found.sort((left, right) => (left[key] > right[key] ? 1 : -1) * (direction === 'DESC' ? -1 : 1));
      }
      return found[0] ?? null;
    },
    find: async ({ where, order }: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'> }) => {
      const found = rows.filter((item) => matches(item, where));
      if (order) {
        const [key, direction] = Object.entries(order)[0] ?? [];
        if (key) found.sort((left, right) => (left[key] > right[key] ? 1 : -1) * (direction === 'DESC' ? -1 : 1));
      }
      return found;
    },
    createQueryBuilder: () => {
      let traceId: string | undefined;
      const builder = {
        select: () => builder,
        where: (_clause: string, params: { traceId?: string }) => {
          traceId = params.traceId;
          return builder;
        },
        orderBy: () => builder,
        addOrderBy: () => builder,
        getMany: async () => rows.filter((item) => !traceId || item.traceId === traceId),
      };
      return builder;
    },
  };
}

describe('ExecutionTraceService', () => {
  it('attaches a provisional Hook trace to the conversation without losing its identity', async () => {
    const projectId = randomUUID();
    const conversationId = randomUUID();
    const generationRunId = randomUUID();
    const provisional = { id: randomUUID(), projectId, conversationId: null, generationRunId, status: 'running' };
    const traces = fakeRepository([provisional]);
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      traces as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      new TraceRedactionService(),
    );
    const trace = await service.ensureConversationTrace({ projectId, conversationId, generationRunId });
    expect(trace.id).toBe(provisional.id);
    expect(traces.rows).toHaveLength(1);
    expect(traces.rows[0]?.conversationId).toBe(conversationId);
  });
  it('persists monotonic events and enforces project scope when reading', async () => {
    const projectId = randomUUID();
    const taskId = randomUUID();
    const traces = fakeRepository();
    const events = fakeRepository();
    const snapshots = fakeRepository();
    const tasks = fakeRepository([{ id: taskId, projectId, agencyId: randomUUID(), debugTraceId: null }]);
    const projects = fakeRepository([{ id: projectId }, { id: randomUUID() }]);
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      traces as any,
      events as any,
      snapshots as any,
      fakeRepository() as any,
      tasks as any,
      projects as any,
      new TraceRedactionService(),
    );

    const trace = await service.startTask(taskId);
    expect(trace?.projectId).toBe(projectId);

    await Promise.all([
      service.appendTaskEvent(taskId, { type: 'step.started', payload: { stepId: 'one' } }),
      service.appendTaskEvent(taskId, { type: 'step.completed', payload: { stepId: 'one' } }),
      service.captureTaskContext(taskId, {
        stepId: 'one',
        modelCallId: 'model-call-one',
        context: { systemPrompt: 'safe', modelConfig: { apiKey: 'sk-never-persist-this' } },
      }),
    ]);

    const detail = await service.queryTrace(projectId, trace!.id);
    expect(detail?.events.map((event) => event.sequence)).toEqual([1, 2, 3, 4]);
    expect(detail?.snapshots[0]).toMatchObject({ modelCallId: 'model-call-one', transportCaptureLevel: 'logical_only' });
    expect(detail?.responsePartBatches).toEqual([]);
    expect(JSON.stringify(detail?.snapshots)).not.toContain('sk-never-persist-this');
    expect(await service.queryTrace(randomUUID(), trace!.id)).toBeNull();
  });

  it('keeps legacy tasks executable without fabricating an unauthorized trace', async () => {
    const taskId = randomUUID();
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository([{ id: taskId, projectId: null }]) as any,
      fakeRepository() as any,
      new TraceRedactionService(),
    );

    expect(await service.startTask(taskId)).toBeNull();
    expect(await service.appendTaskEvent(taskId, { type: 'task.started' })).toBeNull();
  });

  it('captures the complete model request context for a conversation trace', async () => {
    const projectId = randomUUID();
    const conversationId = randomUUID();
    const traces = fakeRepository();
    const events = fakeRepository();
    const snapshots = fakeRepository();
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      traces as any,
      events as any,
      snapshots as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository([{ id: projectId }]) as any,
      new TraceRedactionService(),
    );
    const trace = await service.ensureConversationTrace({ projectId, conversationId, generationRunId: randomUUID() });

    const snapshot = await service.captureConversationContext(trace.id, {
      context: {
        systemPrompt: 'You are the project agent.',
        messages: [{ role: 'user', content: 'Implement the feature.' }],
        skills: [{ name: 'project-skill' }],
        tools: [{ name: 'file_write' }],
        memoryContext: 'Project conventions',
        conversationContext: '',
        unused: null,
        emptyList: [],
        nested: { empty: null, enabled: false, count: 0 },
        attachments: [{ path: 'brief.md' }],
        model: { provider: 'ACP' },
        providerEnvelope: { method: 'session/prompt', apiKey: 'secret-never-store' },
      },
    });

    expect(snapshot?.taskId).toBeNull();
    expect(snapshot?.context).toMatchObject({
      systemPrompt: 'You are the project agent.',
      messages: [{ role: 'user', content: 'Implement the feature.' }],
      skills: [{ name: 'project-skill' }],
      tools: [{ name: 'file_write' }],
      memoryContext: 'Project conventions',
      attachments: [{ path: 'brief.md' }],
    });
    expect(JSON.stringify(snapshot?.context)).not.toContain('secret-never-store');
    expect(snapshot?.context).not.toHaveProperty('conversationContext');
    expect(snapshot?.context).not.toHaveProperty('unused');
    expect(snapshot?.context).not.toHaveProperty('emptyList');
    expect(snapshot?.context).toMatchObject({ nested: { enabled: false, count: 0 } });
    expect(events.rows.at(-1)).toMatchObject({ type: 'model.request', payload: { snapshotId: snapshot?.id, taskId: null, stepId: null } });
  });

  it('creates a new immutable trace when a completed task is retried', async () => {
    const projectId = randomUUID();
    const taskId = randomUUID();
    const traces = fakeRepository();
    const tasks = fakeRepository([{ id: taskId, projectId, debugTraceId: null }]);
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      traces as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      tasks as any,
      fakeRepository([{ id: projectId }]) as any,
      new TraceRedactionService(),
    );

    const first = await service.startTask(taskId);
    await service.finishTask(taskId, 'completed');
    const second = await service.startTask(taskId);

    expect(second?.id).not.toBe(first?.id);
    expect(traces.rows).toHaveLength(2);
    expect(tasks.rows[0].debugTraceId).toBe(second?.id);
  });

  it('rotates the execution epoch when a new runner attempt starts even if the previous trace was left running', async () => {
    const projectId = randomUUID();
    const taskId = randomUUID();
    const traces = fakeRepository();
    const tasks = fakeRepository([{ id: taskId, projectId, debugTraceId: null }]);
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      traces as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      tasks as any,
      fakeRepository([{ id: projectId }]) as any,
      new TraceRedactionService(),
    );

    const first = await service.startTask(taskId, 'attempt-1');
    const idempotent = await service.startTask(taskId, 'attempt-1');
    const retry = await service.startTask(taskId, 'attempt-2');

    expect(idempotent?.id).toBe(first?.id);
    expect(retry?.id).not.toBe(first?.id);
    expect(first?.status).toBe('abandoned');
    expect(retry?.metadata).toEqual({ executionAttemptId: 'attempt-2' });
    expect(tasks.rows[0].debugTraceId).toBe(retry?.id);
  });

  it('reconstructs an exact redacted snapshot larger than the inline envelope', async () => {
    const projectId = randomUUID();
    const taskId = randomUUID();
    const traces = fakeRepository();
    const snapshots = fakeRepository();
    const bodies = fakeRepository();
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      traces as any,
      fakeRepository() as any,
      snapshots as any,
      fakeRepository() as any,
      fakeRepository([{ id: taskId, projectId, debugTraceId: null }]) as any,
      fakeRepository([{ id: projectId }]) as any,
      new TraceRedactionService(),
      bodies as any,
    );
    const largeMessage = 'context-body-'.repeat(20_000);

    const trace = await service.startTask(taskId);
    const snapshot = await service.captureTaskContext(taskId, {
      context: {
        messages: [{ role: 'user', content: largeMessage }],
        providerEnvelope: { apiKey: 'sk-do-not-store-this' },
      },
    });
    const detail = await service.queryTrace(projectId, trace!.id);

    expect(snapshot?.context).toBeNull();
    expect(snapshot?.bodyDigest).toBeString();
    expect(bodies.rows).toHaveLength(1);
    expect((detail?.snapshots[0].context.messages as Array<{ content: string }>)[0].content).toBe(largeMessage);
    expect(JSON.stringify(detail?.snapshots[0].context)).not.toContain('sk-do-not-store-this');
  });

  it('treats a repeated sourceReference as idempotent so ACP tool-call replays never break the UNIQUE constraint', async () => {
    const projectId = randomUUID();
    const taskId = randomUUID();
    const events = fakeRepository();
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      fakeRepository() as any,
      events as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository([{ id: taskId, projectId, debugTraceId: null }]) as any,
      fakeRepository([{ id: projectId }]) as any,
      new TraceRedactionService(),
    );

    await service.startTask(taskId);
    // ACP emits the same tool call across `tool_call` and `tool_call_update`,
    // so distinct idempotency keys carry an identical sourceReference.
    const first = await service.appendTaskEvent(taskId, {
      type: 'tool.call.started',
      source: 'tool',
      sourceReference: 'call-1:stream:tool-call:tool-abc',
      idempotencyKey: 'part:call-1:0:tool',
      payload: { toolName: 'read' },
    });
    const replay = await service.appendTaskEvent(taskId, {
      type: 'tool.call.started',
      source: 'tool',
      sourceReference: 'call-1:stream:tool-call:tool-abc',
      idempotencyKey: 'part:call-1:1:tool',
      payload: { toolName: 'read', input: { path: 'a.ts' } },
    });

    expect(replay?.id).toBe(first?.id);
    expect(events.rows.filter((row) => row.sourceReference === 'call-1:stream:tool-call:tool-abc')).toHaveLength(1);
  });

  it('maps available, purged and invalid response part batches', () => {
    const available = mapResponsePartBatchSummary({
      id: 'batch-1',
      modelCallId: 'call-1',
      messageId: 'message-1',
      partIndexStart: 0,
      partIndexEnd: 1,
      partCount: 2,
      body: JSON.stringify([
        { partIndex: 0, type: 'reasoning-delta', occurredAt: '2026-09-02T20:20:14.000Z', payload: { text: 'think' } },
        { partIndex: 1, type: 'text-delta', occurredAt: '2026-09-02T20:20:20.000Z', payload: { text: 'answer' } },
      ]),
      purged: false,
      firstOccurredAt: new Date('2026-09-02T20:20:14.000Z'),
    } as never);
    const purged = mapResponsePartBatchSummary({
      id: 'batch-2',
      modelCallId: 'call-1',
      partIndexStart: 0,
      partIndexEnd: 0,
      partCount: 1,
      body: null,
      purged: true,
      firstOccurredAt: new Date('2026-09-02T20:20:14.000Z'),
    } as never);
    const invalid = mapResponsePartBatchSummary({
      id: 'batch-3',
      modelCallId: 'call-2',
      partIndexStart: 0,
      partIndexEnd: 0,
      partCount: 1,
      body: '{not-json',
      purged: false,
      firstOccurredAt: new Date('2026-09-02T20:20:14.000Z'),
    } as never);

    expect(available.bodyState).toBe('available');
    expect(available.parts?.map((part) => part.type)).toEqual(['reasoning-delta', 'text-delta']);
    expect(purged.bodyState).toBe('purged');
    expect(purged.parts).toBeNull();
    expect(invalid.bodyState).toBe('available');
    expect(invalid.parts).toBeNull();
  });

  it('attaches redacted multi-step exact provider request JSON and promotes snapshot to exact_transport', async () => {
    const traceId = randomUUID();
    const modelCallId = randomUUID();
    const traces = fakeRepository([{ id: traceId, projectId: randomUUID(), conversationId: randomUUID(), kind: 'conversation', status: 'running' }]);
    const snapshots = fakeRepository();
    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      traces as any,
      fakeRepository() as any,
      snapshots as any,
      fakeRepository() as any,
      fakeRepository() as any,
      fakeRepository() as any,
      new TraceRedactionService(),
    );

    const created = await service.captureConversationContext(traceId, {
      modelCallId,
      context: { modelInput: { messages: [{ role: 'user', content: 'Hello' }] } },
    });
    expect(created).not.toBeNull();
    expect(snapshots.rows[0]?.transportCaptureLevel).toBe('logical_only');

    const attachedStep0 = await service.attachProviderTransportRequest(traceId, {
      modelCallId,
      stepIndex: 0,
      requestBody: {
        model: 'gpt-5',
        apiKey: 'sk-secret-value-12345',
        messages: [{ role: 'user', content: 'Hello exact wire' }],
      },
    });
    expect(attachedStep0).toBe(true);

    const attachedStep1 = await service.attachProviderTransportRequest(traceId, {
      modelCallId,
      stepIndex: 1,
      requestBody: {
        model: 'gpt-5',
        messages: [{ role: 'tool', content: 'Tool output wire' }],
      },
    });
    expect(attachedStep1).toBe(true);

    const updated = snapshots.rows[0] as any;
    expect(updated.transportCaptureLevel).toBe('exact_transport');
    expect(typeof updated.providerRequestDigest).toBe('string');
    expect(updated.context.providerRequestSteps).toHaveLength(2);
    expect(JSON.stringify(updated.context.exactProviderRequest)).not.toContain('sk-secret-value-12345');
    expect(JSON.stringify(updated.context.exactProviderRequest)).toContain('Hello exact wire');
    expect(JSON.stringify(updated.context.providerRequestSteps[1].body)).toContain('Tool output wire');
  });
});
