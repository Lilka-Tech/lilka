import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime/hook-runtime-coordinator';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';
import { MemoryContextAdapter } from '@/server/lilka/messages/outbound/adapters/memory-context.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const warning = { scopeType: 'project', scopeId: 'p', reason: 'One document exceeds the retrieval budget; use memory_read.' };
const event = { boundary: 'context', phase: 'before', operationKind: 'assembly', operationId: 'fixture', planRevision: 0 } as const;
const action = (source: string) => ({
  id: 'retrieval',
  applicable: true,
  expression: 'always',
  failurePolicy: { kind: 'stop' },
  config: { id: randomUUID(), kind: 'retrieval', enabled: true, order: 0, source: { type: 'retrieval', id: source }, queryTemplate: '{{prompt}}', limit: 5 },
});

it('uses only the captured active principal Chronicle setting and refuses account changes during reads', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const principal = randomUUID(),
      other = randomUUID(),
      project = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: project, name: 'Chronicle fixture', ownerId: principal });
    const settings = db.getRepository(HistorySettingEntity);
    const base = { scopeType: 'project' as const, scopeId: project, deviceId: randomUUID(), policy: {} as never, rules: [], enabledAfter: new Date(0) };
    await settings.save({ ...base, principalId: other, chroniclesEnabled: true });
    const own = await settings.save({ ...base, principalId: principal, chroniclesEnabled: false });
    await db.getRepository(ChronicleEntity).save({
      scopeType: MemoryStoreScopeType.PROJECT,
      scopeId: project,
      localDate: '2026-10-17',
      revision: 1,
      summary: 'PROJECT_DERIVED_TIMELINE',
      sources: [],
      batchId: 'fixture',
      taskId: 'fixture',
      agencyVersion: 'fixture',
      promptVersion: 'fixture',
    });
    let account = principal,
      changeOnSecondRead = false,
      reads = 0;
    const content = new HookContentStore();
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: db,
      content,
      moduleRef: { get: () => ({ getOrCreateDefault: async () => ({ id: changeOnSecondRead && ++reads > 1 ? other : account }) }) },
    }) as HookLifecycleActionExecutor;
    const execute = () => executor.execute(action('project-chronicles') as never, event, { user: principal, project, agent: '' }, { context: { query: '' } });
    expect(await execute()).toEqual({});
    await settings.update(own.id, { chroniclesEnabled: true });
    const enabled = await execute();
    expect(enabled.effects).toHaveLength(1);
    expect(content.take((enabled.effects![0] as { contentRef: string }).contentRef)).toContain('PROJECT_DERIVED_TIMELINE');
    account = other;
    expect(await execute()).toEqual({});
    account = principal;
    changeOnSecondRead = true;
    reads = 0;
    expect(await execute()).toEqual({});
    changeOnSecondRead = false;
    await settings.delete(own.id);
    expect(await execute()).toEqual({});
  } finally {
    await db.destroy();
  }
});

it('preserves warning-only retrieval in hook metadata without inserting an empty heading into the model context', async () => {
  const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
    memories: { buildContext: async () => ({ warnings: [warning] }) },
  }) as HookLifecycleActionExecutor;
  expect(await executor.execute(action('project-memory') as never, event, { user: 'u', project: 'p', agent: '' }, {})).toEqual({
    metadata: { memoryWarnings: [warning] },
  });
});

it('records degraded principal memory in the trace while returning the original bundle', async () => {
  const entries: any[] = [],
    bundle = { warnings: [warning] };
  const adapter = new MemoryContextAdapter(
    { execute: async () => bundle } as never,
    { appendExecutionEvent: async (...args: any[]) => entries.push(args) } as never,
  );
  expect(await adapter.buildContext({ query: '', traceId: 'trace' })).toBe(bundle);
  expect(entries).toHaveLength(1);
  expect(entries[0][0]).toBe('trace');
  expect(entries[0][1]).toMatchObject({ type: 'memory.context.degraded', status: 'degraded', payload: { warnings: [warning] } });
  entries.length = 0;
  await adapter.buildContext({ query: '' });
  expect(entries).toHaveLength(0);
});

it('writes a visible degradation event for completed hook retrieval warnings with a stable idempotency key', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const projectId = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Trace fixture' });
    const entries: any[] = [];
    const writer = new HookLifecycleTraceWriter(db, { appendExecutionEvent: async (...args: any[]) => entries.push(args) } as never);
    await writer.record(
      {
        hookExecutionId: 'hook',
        actionExecutionId: 'execution',
        actionId: 'retrieval',
        planRevision: '1',
        event: 'user_message_before',
        status: 'completed',
        attempt: 1,
        condition: null,
        effectTypes: [],
        identity: {},
        metadata: { memoryWarnings: [warning] },
        errorCode: null,
        cancellationReason: null,
      },
      { ...event, projectId, runId: randomUUID() },
    );
    expect(entries.map((entry) => entry[1].type)).toEqual(['hook.action.completed', 'memory.context.degraded']);
    expect(entries[1][1]).toMatchObject({ idempotencyKey: 'hook:retrieval:1:memory-degraded', payload: { warnings: [warning] } });
  } finally {
    await db.destroy();
  }
});

it('does not retry a successful hook when the additive memory diagnostic cannot be persisted', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const projectId = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Diagnostic fault fixture' });
    const writer = new HookLifecycleTraceWriter(db, {
      appendExecutionEvent: async (_id: string, entry: any) => {
        if (entry.type === 'memory.context.degraded') throw new Error('fixture storage failure');
      },
    } as never);
    let calls = 0;
    const result = await new HookRuntimeCoordinator().execute({
      plan: {
        event: 'tool_calling_after',
        revision: '1',
        definitions: [
          { id: 'd', actions: [{ id: 'a', applicable: true, expression: 'always', config: {}, failurePolicy: { kind: 'retry', maxAttempts: 2, delayMs: 0 } }] },
        ],
      },
      state: { toolOutput: { value: 'before' } },
      executeAction: async () => {
        calls++;
        return {
          metadata: { memoryWarnings: [warning] },
          effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/value', value: 'after' }] }],
        };
      },
      onEvent: (runtime) => writer.record(runtime, { ...event, projectId, runId: 'diagnostic-fixture' }),
    });
    expect(calls).toBe(1);
    expect(result.state).toEqual({ toolOutput: { value: 'after' } });
    expect(result.events.map(({ status }) => status)).toEqual(['started', 'completed']);
  } finally {
    await db.destroy();
  }
});

it('keeps a recoverable memory bundle when its trace diagnostic fails', async () => {
  const bundle = { warnings: [warning] };
  const adapter = new MemoryContextAdapter(
    { execute: async () => bundle } as never,
    {
      appendExecutionEvent: async () => {
        throw new Error('fixture trace failure');
      },
    } as never,
  );
  expect(await adapter.buildContext({ query: '', traceId: 'trace' })).toBe(bundle);
});
