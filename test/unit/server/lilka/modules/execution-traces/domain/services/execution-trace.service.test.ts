import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { diagnosticStorageUsage, migrateDiagnosticStorageBudget } from '@/server/lilka/messages/journal/application/services/diagnostic-storage-budget';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointSourceEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-source.entity';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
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

describe('1.10 — ExecutionTraceService unbounded export & full execution summary', () => {
  const databases: DataSource[] = [];

  afterEach(async () => {
    for (const db of databases.splice(0)) {
      if (db.isInitialized) await db.destroy();
    }
  });

  async function createSqliteService() {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [
        ExecutionTraceEntity,
        TraceEventEntity,
        ExecutionModelCallEntity,
        ResponsePartBatchEntity,
        ContextSnapshotEntity,
        ContextSnapshotBodyEntity,
        ContextCheckpointEntity,
        ContextCheckpointSourceEntity,
      ],
      synchronize: true,
    }).initialize();
    databases.push(db);

    const service = new ExecutionTraceService(
      createPinoLoggerMock() as any,
      db.getRepository(ExecutionTraceEntity),
      db.getRepository(TraceEventEntity),
      db.getRepository(ContextSnapshotEntity),
      db.getRepository(ContextCheckpointEntity),
      fakeRepository() as any,
      fakeRepository() as any,
      new TraceRedactionService(),
      db.getRepository(ContextSnapshotBodyEntity),
      db,
    );
    return { db, service };
  }

  function buildSyntheticEventRows(traceId: string, startedAt: Date, call1Id: string, call3Id: string, totalEvents: number): Partial<TraceEventEntity>[] {
    const specialEvents: Record<number, { type: string; modelCallId: string | null; payload: Record<string, unknown> }> = {
      // Duplicate usage for call1 on event payload must NOT double-count
      1: { type: 'model.response.completed', modelCallId: call1Id, payload: { usage: { inputTokens: 1000, outputTokens: 250, totalTokens: 1250 } } },
      // Fallback usage for call3 whose entity row had usage: null
      2: { type: 'model.response.completed', modelCallId: call3Id, payload: { usage: { inputTokens: 200, outputTokens: 50 } } },
      3: { type: 'tool.call.started', modelCallId: call1Id, payload: { toolName: 'tool_3' } },
      4: { type: 'tool.call.started', modelCallId: call1Id, payload: { toolName: 'tool_4' } },
      5: { type: 'tool.call.started', modelCallId: call1Id, payload: { toolName: 'tool_5' } },
      6: { type: 'tool.call.completed', modelCallId: call1Id, payload: { toolName: 'tool_6' } },
      7: { type: 'tool.call.completed', modelCallId: call1Id, payload: { toolName: 'tool_7' } },
      8: { type: 'tool.call.failed', modelCallId: call1Id, payload: { toolName: 'tool_5', errorCode: 'EFAIL' } },
      // Hook with 2 mutations in inspection metadata
      9: {
        type: 'hook.action.completed',
        modelCallId: null,
        payload: {
          effectTypes: ['tool.input.patch', 'context.append'],
          metadata: { inspection: { outcome: 'mutated', mutations: [{ kind: 'a' }, { kind: 'b' }] } },
        },
      },
      // DB hook with effectTypes only
      10: { type: 'hook.action.completed', modelCallId: null, payload: { effectTypes: ['context.append'] } },
      // Hook that blocked without explicit mutations list
      11: {
        type: 'hook.action.completed',
        modelCallId: null,
        payload: { effectTypes: [], metadata: { inspection: { outcome: 'blocked', mutations: [] } } },
      },
      // Hook started / passed -> 0 mutations
      12: { type: 'hook.action.started', modelCallId: null, payload: { effectTypes: ['ignored'] } },
      13: {
        type: 'hook.action.completed',
        modelCallId: null,
        payload: { effectTypes: [], metadata: { inspection: { outcome: 'passed', mutations: [] } } },
      },
    };

    const eventRows: Partial<TraceEventEntity>[] = [];
    for (let seq = 1; seq <= totalEvents; seq += 1) {
      const override = specialEvents[seq] ?? { type: 'response.part', modelCallId: call1Id, payload: { seq } };
      eventRows.push({
        id: randomUUID(),
        traceId,
        sequence: seq,
        type: override.type,
        modelCallId: override.modelCallId,
        payloadVersion: 2,
        payload: override.payload,
        occurredAt: new Date(startedAt.getTime() + seq * 10),
      });
    }
    return eventRows;
  }

  it('paginates beyond the 500-event cap in exportFullExecution & exportEvents(unbounded) and aggregates mixed AI SDK usage and counters', async () => {
    const { db, service } = await createSqliteService();
    const projectId = randomUUID();
    const traceId = randomUUID();
    const startedAt = new Date('2026-12-21T10:00:00.000Z');
    const completedAt = new Date('2026-12-21T10:00:12.500Z');

    await db.getRepository(ExecutionTraceEntity).save({
      id: traceId,
      projectId,
      conversationId: randomUUID(),
      kind: 'conversation',
      status: 'completed',
      schemaVersion: 2,
      lastEventSequence: 620,
      startedAt,
      completedAt,
    });

    const call1Id = randomUUID();
    const call2Id = randomUUID();
    const call3Id = randomUUID();
    await db.getRepository(ExecutionModelCallEntity).save([
      // AI SDK v6 nested details shape
      {
        id: call1Id,
        executionId: traceId,
        idempotencyKey: 'call-1',
        phase: 'initial',
        backendAttempt: 1,
        status: 'completed',
        preparedAt: new Date('2026-12-21T10:00:01.000Z'),
        nextPartIndex: 0,
        usage: {
          inputTokens: 1000,
          outputTokens: 250,
          totalTokens: 1250,
          inputTokenDetails: { cacheReadTokens: 400 },
          outputTokenDetails: { reasoningTokens: 80 },
        },
      },
      // Legacy / flat usage shape without totalTokens (must sum input + output)
      {
        id: call2Id,
        executionId: traceId,
        idempotencyKey: 'call-2',
        phase: 'initial',
        backendAttempt: 1,
        status: 'completed',
        preparedAt: new Date('2026-12-21T10:00:05.000Z'),
        nextPartIndex: 0,
        usage: {
          promptTokens: 500,
          completionTokens: 100,
          cachedInputTokens: 120,
          reasoningTokens: 20,
        },
      },
      // Model call with null usage on entity -> should fall back to model.response.completed event usage without double-counting call1
      {
        id: call3Id,
        executionId: traceId,
        idempotencyKey: 'call-3',
        phase: 'retry',
        backendAttempt: 2,
        status: 'completed',
        preparedAt: new Date('2026-12-21T10:00:08.000Z'),
        nextPartIndex: 0,
        usage: null,
      },
    ]);

    const eventRows = buildSyntheticEventRows(traceId, startedAt, call1Id, call3Id, 620);
    // Insert in chunks to stay under SQLite parameter limit
    for (let offset = 0; offset < eventRows.length; offset += 100) {
      await db.getRepository(TraceEventEntity).insert(eventRows.slice(offset, offset + 100));
    }

    const full = await service.exportFullExecution(traceId);
    expect(full).not.toBeNull();
    expect(full!.execution.id).toBe(traceId);
    expect(full!.events).toHaveLength(620);
    expect(full!.events[0]?.sequence).toBe(1);
    expect(full!.events.at(-1)?.sequence).toBe(620);
    expect(full!.modelCalls).toHaveLength(3);
    expect(full!.summary).toEqual({
      inputTokens: 1700, // 1000 + 500 + 200
      cachedInputTokens: 520, // 400 + 120
      outputTokens: 400, // 250 + 100 + 50
      reasoningTokens: 100, // 80 + 20
      totalTokens: 2100, // 1250 + 600 + 250
      modelCallCount: 3,
      toolCallCount: 3,
      toolErrorCount: 1,
      hookMutationCount: 4, // 2 + 1 + 1 (started & passed ignored)
      durationMs: 12_500,
    });

    // Verify bounded exportEvents still caps at 500 while unbounded returns all 620
    const bounded = await service.exportEvents({ projectId, executionId: traceId });
    const boundedParsed = JSON.parse(bounded!.content);
    expect(boundedParsed.events).toHaveLength(500);
    expect(boundedParsed.manifest.limited).toBe(true);
    expect(boundedParsed.manifest.omittedCount).toBe(120);

    const unbounded = await service.exportEvents({ projectId, executionId: traceId, unbounded: true });
    const unboundedParsed = JSON.parse(unbounded!.content);
    expect(unboundedParsed.events).toHaveLength(620);
    expect(unboundedParsed.manifest.maxEvents).toBeNull();
    expect(unboundedParsed.manifest.limited).toBe(false);
    expect(unboundedParsed.manifest.omittedCount).toBe(0);

    expect(await service.exportFullExecution(randomUUID())).toBeNull();
  });

  it('bounds providerRequestSteps and prunes superseded ContextSnapshotBody rows without exhausting diagnostic storage quota', async () => {
    const { db, service } = await createSqliteService();
    await migrateDiagnosticStorageBudget(db, { bytes: 4 * 1024 * 1024, rows: 10_000 });

    const traceId = randomUUID();
    const modelCallId = randomUUID();
    const conversationId = randomUUID();

    await db.getRepository(ExecutionTraceEntity).insert({
      id: traceId,
      kind: 'conversation',
      status: 'running',
      conversationId,
      startedAt: new Date(),
    });
    await db.getRepository(ExecutionModelCallEntity).insert({
      id: modelCallId,
      executionId: traceId,
      idempotencyKey: 'call-budget-test',
      phase: 'initial',
      backendAttempt: 1,
      status: 'streaming',
      preparedAt: new Date(),
      nextPartIndex: 0,
      usage: null,
    });

    await service.captureConversationContext(traceId, {
      modelCallId,
      context: { modelInput: { messages: [{ role: 'user', content: 'initial' }] } },
    });

    for (let stepIndex = 0; stepIndex < 30; stepIndex++) {
      const ok = await service.attachProviderTransportRequest(traceId, {
        modelCallId,
        stepIndex,
        requestBody: {
          model: 'gemini-3-flash-preview',
          stepIndex,
          payload: `step-${stepIndex}-${'x'.repeat(220 * 1024)}`,
        },
      });
      expect(ok).toBe(true);
    }

    const bodyRows = await db.getRepository(ContextSnapshotBodyEntity).find();
    expect(bodyRows).toHaveLength(1);

    const budget = await diagnosticStorageUsage(db.manager);
    expect(Number(budget.usedBytes)).toBeLessThan(3 * 1024 * 1024);

    const parsed = JSON.parse(bodyRows[0]!.content) as {
      exactProviderRequest: { stepIndex: number };
      providerRequestSteps: Array<{ stepIndex: number }>;
    };
    expect(parsed.exactProviderRequest.stepIndex).toBe(0);
    expect(parsed.providerRequestSteps[0]?.stepIndex).toBe(0);
    expect(parsed.providerRequestSteps.at(-1)?.stepIndex).toBe(29);

    // When diagnostic storage quota is genuinely full, optional wire capture degrades cleanly instead of throwing
    await db.manager.query('UPDATE diagnostic_storage_budget SET maxBytes = usedBytes WHERE id = 1');
    const degraded = await service.attachProviderTransportRequest(traceId, {
      modelCallId,
      stepIndex: 30,
      requestBody: { model: 'gemini-3-flash-preview', payload: 'y'.repeat(250 * 1024) },
    });
    expect(degraded).toBe(false);
  });
});
