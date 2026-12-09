import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { ConversationRepositoryAdapter } from '@/server/lilka/conversations/outbound/adapters/conversation.repository.adapter';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ScopedLifecycleSink, type SinkLifecycleEvent } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { IdleSkillReviewService } from '@/server/lilka/hooks/domain/services/idle-skill-review.service';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { StableAgentLifecycle } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import type { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

describe('scoped lifecycle sink', () => {
  let db: DataSource;
  const scope = {
    user: randomUUID(),
    project: randomUUID(),
    agent: randomUUID(),
  };
  const actionId = randomUUID();
  const seen: string[] = [];
  const event = (phase: SinkLifecycleEvent['phase']): SinkLifecycleEvent => ({
    boundary: 'run',
    phase,
    operationId: 'run-1',
    runId: 'run-1',
    planRevision: 0,
    userId: scope.user,
    projectId: scope.project,
    agentId: scope.agent,
  });

  beforeAll(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [LILKA_SQLITE_ENTITIES],
    }).initialize();
  });
  afterAll(() => db.destroy());

  it('executes a persisted scoped plan and retains the captured revision through completion', async () => {
    const repository = new HookConfigurationRepository(db);
    await repository.createDefinition(
      {
        ownerType: 'project',
        ownerId: scope.project,
        event: 'session_end',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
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
            transform: { type: 'transform', id: 'test' },
            config: {},
          },
          failurePolicy: { kind: 'stop' },
          revision: 1,
        },
      ],
    );
    const sink = new ScopedLifecycleSink(
      db,
      async () => scope.user,
      async (action) => {
        seen.push(action.id);
        return {};
      },
      (runtime) => {
        if (runtime.status === 'completed')
          expect(runtime.provenance).toEqual({
            sourceScope: 'project',
            resolutionReason: 'compose',
            order: 0,
            tieBreak: actionId,
            executor: 'transform',
            failurePolicy: 'stop',
            fallback: null,
          });
      },
    );
    await sink.emit(event('before'));
    await db.getRepository('HookDefinitionEntity').update({ ownerId: scope.project }, { enabled: false });
    await sink.emit(event('after'));
    expect(seen).toEqual([actionId]);
  });

  it('dispatches captured session, turn and cancellation events (model dropped)', async () => {
    const projectId = randomUUID();
    const userId = randomUUID();
    const agentId = randomUUID();
    const seen: string[] = [];
    for (const eventName of ['session_start', 'agent_message_before', 'run_cancel'] as const) {
      const id = randomUUID();
      await new HookConfigurationRepository(db).createDefinition(
        { ownerType: 'project', ownerId: projectId, event: eventName, resolution: 'compose', enabled: true, order: 0, revision: 1 },
        [
          {
            id,
            kind: 'command',
            enabled: true,
            order: 0,
            condition: null,
            config: { id, kind: 'command', enabled: true, order: 0, condition: null, argv: ['true'], cwd: 'project', timeoutMs: 1000, outputLimit: 1024 },
            failurePolicy: { kind: 'stop' },
            revision: 1,
          },
        ],
      );
    }
    const sink = new ScopedLifecycleSink(
      db,
      async () => userId,
      async (_action, boundary) => {
        seen.push(boundary.eventName ?? `${boundary.boundary}.${boundary.phase}`);
        return {};
      },
    );
    const base = { ...event('before'), runId: randomUUID(), operationId: 'captured-boundaries', projectId, userId, agentId };
    await sink.emit(base);
    await sink.emit({ ...base, boundary: 'turn' });
    // The `model` boundary was dropped: emitting it produces no event.
    const cancellation = new AbortController();
    cancellation.abort();
    await sink.emit({ ...base, phase: 'cancel', signal: cancellation.signal });
    expect(seen).toEqual(['session_start', 'agent_message_before', 'run_cancel']);
  });

  it('applies tool input and output patches to the payload passed across the boundary', async () => {
    const repository = new HookConfigurationRepository(db);
    const beforeId = randomUUID();
    const afterId = randomUUID();
    for (const [eventName, id] of [
      ['tool_calling_before', beforeId],
      ['tool_calling_after', afterId],
    ] as const) {
      await repository.createDefinition(
        {
          ownerType: 'agent',
          ownerId: scope.agent,
          event: eventName,
          resolution: 'compose',
          enabled: true,
          order: 0,
          revision: 1,
          condition: { op: 'eq', path: 'tool.name', value: 'run_shell' },
        },
        [
          {
            id,
            kind: 'transform',
            enabled: true,
            order: 0,
            condition: null,
            config: {
              id,
              kind: 'transform',
              enabled: true,
              order: 0,
              condition: null,
              transform: { type: 'transform', id: 'test' },
              config: {},
            },
            failurePolicy: { kind: 'stop' },
            revision: 1,
          },
        ],
      );
    }
    const sink = new ScopedLifecycleSink(
      db,
      async () => scope.user,
      async (action) => ({
        effects:
          action.id === beforeId
            ? [
                {
                  type: 'tool.input.patch',
                  patch: [{ op: 'replace', path: '/command', value: 'safe' }],
                },
              ]
            : [
                {
                  type: 'tool.output.patch',
                  patch: [{ op: 'replace', path: '/output', value: 'filtered' }],
                },
              ],
      }),
    );
    const run = {
      ...event('before'),
      operationId: 'run-tool',
      runId: 'run-tool',
    };
    await sink.emit(run);
    const tool = {
      ...run,
      boundary: 'tool' as const,
      operationId: 'tool-1',
      toolName: 'run_shell',
    };
    const before = await sink.execute({ ...tool, phase: 'before' }, { toolInput: { command: 'unsafe' } });
    const after = await sink.execute({ ...tool, phase: 'after' }, { toolOutput: { output: 'raw' } });
    expect(before.toolInput).toEqual({ command: 'safe' });
    expect(after.toolOutput).toEqual({ output: 'filtered' });
  });

  it('injects retrieved context content from the protected reference into the prepared prompt', async () => {
    const content = new HookContentStore();
    const id = randomUUID();
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'user',
        ownerId: scope.user,
        event: 'user_message_before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
      },
      [
        {
          id,
          kind: 'retrieval',
          enabled: true,
          order: 0,
          condition: null,
          config: {
            id,
            kind: 'retrieval',
            enabled: true,
            order: 0,
            condition: null,
            source: { type: 'retrieval', id: 'user-memory' },
            queryTemplate: 'request',
            limit: 1,
          },
          failurePolicy: { kind: 'stop' },
          revision: 1,
        },
      ],
    );
    const sink = new ScopedLifecycleSink(
      db,
      async () => scope.user,
      async () => ({
        effects: [
          {
            type: 'context.append',
            section: 'memory',
            contentRef: content.put('Remember the current project choice'),
          },
        ],
      }),
    );
    await sink.emit({
      ...event('before'),
      operationId: 'run-context',
      runId: 'run-context',
    });
    const prepared = await new ScopedConversationContextPlanExecutor(sink, content).execute({
      projectId: scope.project,
      agentId: scope.agent,
      conversationId: randomUUID(),
      generationRunId: 'run-context',
      prompt: 'request',
    });
    expect(prepared.turnContext).toBe('Remember the current project choice');
    expect(prepared.context.sections).toEqual(['Remember the current project choice']);
  });

  it('keeps mixed retrieval sections in declared Action order', async () => {
    const projectId = randomUUID();
    const userId = randomUUID();
    const first = randomUUID();
    const second = randomUUID();
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'project',
        ownerId: projectId,
        event: 'user_message_before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
      },
      [first, second].map((id, order) => ({
        id,
        kind: 'retrieval',
        enabled: true,
        order,
        condition: null,
        config: {
          id,
          kind: 'retrieval',
          enabled: true,
          order,
          condition: null,
          source: { type: 'retrieval', id: 'file' },
          queryTemplate: 'content',
          limit: 1,
        },
        failurePolicy: { kind: 'stop' },
        revision: 1,
      })),
    );
    const content = new HookContentStore();
    const sink = new ScopedLifecycleSink(
      db,
      async () => userId,
      async (action) => ({
        effects: [
          {
            type: 'context.append',
            section: action.id === first ? 'files' : 'memory',
            contentRef: content.put(action.id === first ? 'First file' : 'Second memory'),
          },
        ],
      }),
    );
    const prepared = await new ScopedConversationContextPlanExecutor(sink, content).execute({
      projectId,
      agentId: scope.agent,
      conversationId: randomUUID(),
      prompt: 'request',
    });
    expect(prepared.context.sections).toEqual(['First file', 'Second memory']);
    expect(prepared.turnContext).toBe('First file\n\nSecond memory');
  });

  it('uses the configured compression transform to select the core compressor', async () => {
    const projectId = randomUUID();
    const userId = randomUUID();
    const actionId = randomUUID();
    const repository = new HookConfigurationRepository(db);
    const definition = await repository.createDefinition(
      {
        ownerType: 'project',
        ownerId: projectId,
        event: 'context_compression_before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
        condition: { op: 'eq', path: 'operation.kind', value: 'compression' },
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
            transform: { type: 'transform', id: 'compression' },
            config: {},
          },
          failurePolicy: { kind: 'stop' },
          revision: 1,
        },
      ],
    );
    const content = new HookContentStore();
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), { content }) as HookLifecycleActionExecutor;
    const sink = new ScopedLifecycleSink(
      db,
      async () => userId,
      (action, boundary, owners, state) => executor.execute(action, boundary, owners, state),
    );
    const compressionEvent = {
      boundary: 'context' as const,
      phase: 'before' as const,
      operationId: 'compression',
      planRevision: 0,
      projectId,
      operationKind: 'compression',
      runId: randomUUID(),
      userId,
    };
    const enabled = await sink.execute(compressionEvent, { context: { tokenCount: 100 } });
    expect(content.take((enabled.context as { messages: string }).messages)).toBe('compression-selected');
    await db.getRepository('HookDefinitionEntity').update({ id: definition.id }, { enabled: false });
    const disabled = await sink.execute({ ...compressionEvent, runId: randomUUID() }, { context: { tokenCount: 100 } });
    expect((disabled.context as { messages?: string }).messages).toBeUndefined();
  });

  it('skips the compressor below its Hook token threshold', async () => {
    const projectId = randomUUID();
    const userId = randomUUID();
    const id = randomUUID();
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'project',
        ownerId: projectId,
        event: 'context_compression_before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
        condition: { op: 'gte', path: 'context.tokenCount', value: 100 },
      },
      [
        {
          id,
          kind: 'transform',
          enabled: true,
          order: 0,
          condition: null,
          config: {
            id,
            kind: 'transform',
            enabled: true,
            order: 0,
            condition: null,
            transform: { type: 'transform', id: 'compression' },
            config: {},
          },
          failurePolicy: { kind: 'stop' },
          revision: 1,
        },
      ],
    );
    const content = new HookContentStore();
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), { content }) as HookLifecycleActionExecutor;
    const sink = new ScopedLifecycleSink(
      db,
      async () => userId,
      (action, boundary, owners, state) => executor.execute(action, boundary, owners, state),
    );
    const compressionEvent = {
      boundary: 'context' as const,
      phase: 'before' as const,
      operationId: 'compression-threshold',
      planRevision: 0,
      projectId,
      userId,
      operationKind: 'compression',
      runId: randomUUID(),
    };
    const below = await sink.execute(compressionEvent, { context: { tokenCount: 99 } });
    expect((below.context as { messages?: string }).messages).toBeUndefined();
    const above = await sink.execute({ ...compressionEvent, runId: randomUUID() }, { context: { tokenCount: 100 } });
    expect(content.take((above.context as { messages: string }).messages)).toBe('compression-selected');
  });

  it('loads configured AGENTS instructions once and preserves a side-chat snapshot', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-agents-hook-'));
    try {
      await mkdir(join(directory, '.agents'));
      await writeFile(join(directory, '.agents', 'agents.md'), 'Use the project checklist.');
      const projectId = randomUUID();
      const rootId = randomUUID();
      const childId = randomUUID();
      await db.getRepository(ProjectEntity).save({
        id: projectId,
        name: 'Instructions',
        localFolderPath: directory,
      });
      await db.getRepository(ConversationEntity).save({
        id: rootId,
        title: 'Root',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId,
      });
      await db.getRepository(ConversationEntity).save({
        id: childId,
        title: 'Side',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId,
        parentConversationId: rootId,
        sessionContext: 'Inherited transcript',
      });
      const content = new HookContentStore();
      const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
        dataSource: db,
        content,
        portableRoots: new PortableRootResolver(),
        portableFiles: new PortableFilesystem(),
      }) as HookLifecycleActionExecutor;
      const id = randomUUID();
      const action = {
        id,
        applicable: true,
        expression: 'always',
        failurePolicy: { kind: 'stop' },
        config: {
          id,
          kind: 'retrieval',
          enabled: true,
          order: 0,
          condition: null,
          source: { type: 'retrieval', id: 'agents-md' },
          queryTemplate: '',
          limit: 1,
        },
      };
      const boundary = {
        ...event('before'),
        boundary: 'context' as const,
        operationKind: 'assembly',
        projectId,
      };
      const loaded = await executor.execute(
        action,
        boundary,
        { user: scope.user, project: projectId, agent: scope.agent },
        { context: { cwd: directory, conversationId: rootId } },
      );
      expect(content.take((loaded.effects?.[0] as { contentRef: string }).contentRef)).toContain('Use the project checklist.');
      expect(loaded.metadata).toMatchObject({ cacheDecision: 'loaded', fileId: `${projectId}:workspace:agents.md` });
      expect(JSON.stringify(loaded.metadata)).not.toContain('Use the project checklist.');
      expect((await db.getRepository(ConversationEntity).findOneByOrFail({ id: rootId })).sessionContext).toContain('Use the project checklist.');
      const inherited = await executor.execute(
        action,
        boundary,
        { user: scope.user, project: projectId, agent: scope.agent },
        { context: { cwd: '/different', conversationId: childId } },
      );
      expect(content.take((inherited.effects?.[0] as { contentRef: string }).contentRef)).toBe('Inherited transcript');
      expect(inherited.metadata).toMatchObject({ cacheDecision: 'side-chat-inherited', fileId: null });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('emits context.error without publishing partial context when an Action fails', async () => {
    const id = randomUUID();
    const owner = randomUUID();
    await new HookConfigurationRepository(db).createDefinition(
      {
        ownerType: 'project',
        ownerId: owner,
        event: 'user_message_before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        revision: 1,
      },
      [
        {
          id,
          kind: 'retrieval',
          enabled: true,
          order: 0,
          condition: null,
          config: {
            id,
            kind: 'retrieval',
            enabled: true,
            order: 0,
            condition: null,
            source: { type: 'retrieval', id: 'file' },
            queryTemplate: 'missing',
            limit: 1,
          },
          failurePolicy: { kind: 'stop' },
          revision: 1,
        },
      ],
    );
    const boundaries: string[] = [];
    const sink = new ScopedLifecycleSink(
      db,
      async () => scope.user,
      async () => {
        throw new Error('SOURCE_FAILED');
      },
      undefined,
      (boundary) => {
        boundaries.push(`${boundary.boundary}.${boundary.phase}`);
      },
    );
    const executor = new ScopedConversationContextPlanExecutor(sink, new HookContentStore());
    await expect(
      executor.execute({
        projectId: owner,
        agentId: scope.agent,
        conversationId: randomUUID(),
        prompt: 'request',
      }),
    ).rejects.toThrow();
    // context.error maps to no event (silent skip), but onBoundary still fires
    // for every dispatched boundary — including the terminal error boundary.
    expect(boundaries).toEqual(['context.error']);
  });

  it('persists pre-conversation Action events in a provisional trace without protected payloads', async () => {
    const persisted: Array<{
      traceId: string;
      event: Record<string, unknown>;
    }> = [];
    const writer = new HookLifecycleTraceWriter(db, {
      appendExecutionEvent: async (traceId: string, event: Record<string, unknown>) => {
        persisted.push({ traceId, event });
      },
    } as unknown as ExecutionTraceService);
    const runId = randomUUID();
    const boundary = { ...event('before'), operationId: runId, runId };
    await writer.record(
      {
        hookExecutionId: 'hook-1',
        actionExecutionId: 'action-execution-1',
        actionId: actionId,
        planRevision: 'revision-1',
        event: 'session_start',
        status: 'completed',
        attempt: 1,
        condition: { expression: 'always', matched: true },
        effectTypes: [],
        identity: { agentId: scope.agent },
        provenance: {
          sourceScope: 'project',
          resolutionReason: 'compose',
          order: 0,
          tieBreak: actionId,
          executor: 'command',
          failurePolicy: 'continue',
          fallback: null,
        },
        errorCode: null,
        cancellationReason: null,
      },
      boundary,
    );
    const trace = await db.getRepository(ExecutionTraceEntity).findOneByOrFail({ generationRunId: runId });
    expect(trace).toMatchObject({
      projectId: scope.project,
      conversationId: null,
      generationRunId: runId,
    });
    expect(persisted[0]?.traceId).toBe(trace.id);
    expect(persisted[0]?.event.payload).toMatchObject({ sourceScope: 'project', executor: 'command', failurePolicy: 'continue', tieBreak: actionId });
    expect(JSON.stringify(persisted[0]?.event)).not.toContain('protected-memory');
  });

  it('keeps diagnostic transactions active while parallel runs ensure project Hook defaults', async () => {
    const defaults = new ProjectHookDefaultsService(db);
    const agent = randomUUID();
    await defaults.ensureForLilkagent(agent, scope.project);
    const checks = Array.from({ length: 8 }, async () => {
      await runSerializedTransaction(db, async (manager) => {
        expect(manager.queryRunner?.isTransactionActive).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 2));
        expect(manager.queryRunner?.isTransactionActive).toBe(true);
        await manager.query('SELECT 1');
      });
    });
    await Promise.all([...checks, ...Array.from({ length: 8 }, () => defaults.ensureForLilkagent(agent, scope.project))]);
    const hooks = await new HookConfigurationRepository(db).listForOwner('agent', agent);
    expect(new Set(hooks.map((hook) => hook.migrationSource?.kind)).size).toBe(hooks.length);
    expect(db.createQueryRunner().isTransactionActive).toBe(false);
  });

  it('creates lilkagent user-memory extraction once and respects later deletion', async () => {
    const agentId = randomUUID();
    const migration = new ProjectHookDefaultsService(db);
    await migration.ensureForLilkagent(agentId, scope.project);
    const repository = new HookConfigurationRepository(db);
    const definitions = await repository.listForOwner('agent', agentId);
    const userExtraction = definitions.find((row) => row.migrationSource?.kind === 'lilkagent-memory-extraction-user-v2');
    expect(userExtraction?.actions[0]?.config).toMatchObject({
      kind: 'transform',
      transform: { id: 'memory-extraction' },
      config: { scope: 'user' },
    });
    await repository.deleteDefinition(userExtraction!.id, userExtraction!.revision);
    await migration.ensureForLilkagent(agentId, scope.project);
    expect(await repository.listForOwner('agent', agentId)).toHaveLength(definitions.length - 1);
  });
  it('keeps a completed answer when the default auxiliary title fails and records the failure without replay', async () => {
    const agent = randomUUID();
    const defaults = new ProjectHookDefaultsService(db);
    await defaults.ensureForLilkagent(agent, scope.project);
    const hooks = new HookConfigurationRepository(db);
    const title = (await hooks.listForOwner('agent', agent)).find((row) => row.migrationSource?.kind === 'lilkagent-conversation-title-v2')!;
    expect(title.actions[0]?.failurePolicy).toEqual({ kind: 'continue' });
    // Simulate an unedited legacy seeded default. Ensuring defaults upgrades only that policy.
    await db.getRepository(HookActionEntity).update(title.actions[0]!.id, { failurePolicy: { kind: 'stop' }, revision: 1 });
    await defaults.ensureForLilkagent(agent, scope.project);
    expect((await hooks.listForOwner('agent', agent)).find((row) => row.id === title.id)?.actions[0]?.failurePolicy).toEqual({ kind: 'continue' });
    let titleAttempts = 0;
    let mainExecutions = 0;
    const diagnostics: any[] = [];
    const sink = new ScopedLifecycleSink(
      db,
      async () => scope.user,
      async () => {
        titleAttempts++;
        throw new Error('TITLE_PROVIDER_UNAVAILABLE');
      },
      (value) => {
        diagnostics.push(value);
      },
    );
    const lifecycle = new StableAgentLifecycle(sink);
    async function* answer() {
      mainExecutions++;
      yield { text: 'Completed answer' };
      return 'answer-id';
    }
    const stream = lifecycle.executeStream(
      { boundary: 'run', operationId: randomUUID(), planRevision: 0, userId: scope.user, projectId: scope.project, agentId: agent, trigger: 'conversation' },
      answer(),
    );
    expect(await stream.next()).toEqual({ done: false, value: { text: 'Completed answer' } });
    expect(await stream.next()).toEqual({ done: true, value: 'answer-id' });
    expect(mainExecutions).toBe(1);
    expect(titleAttempts).toBe(1);
    expect(diagnostics.some((row) => row.status === 'failed')).toBe(true);
  });

  it('reads legacy action metadata consistently with the metadata used by execution', async () => {
    const repository = new HookConfigurationRepository(db);
    const id = randomUUID();
    const definition = await repository.createDefinition(
      { ownerType: 'project', ownerId: scope.project, event: 'session_start', resolution: 'compose', enabled: true, order: 0, revision: 1 },
      [
        {
          id,
          kind: 'transform',
          enabled: false,
          order: 9,
          condition: { op: 'eq', path: 'tool.name', value: 'run_shell' },
          revision: 1,
          config: { id, kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'test' }, config: {} },
          failurePolicy: { kind: 'continue' },
        },
      ],
    );
    const saved = await repository.findDefinition(definition.id);
    expect(saved?.actions[0]?.config).toMatchObject({ enabled: false, order: 9, condition: { op: 'eq', path: 'tool.name', value: 'run_shell' } });
    expect((await repository.listForOwner('project', scope.project)).find((row) => row.id === definition.id)?.actions[0]?.config).toEqual(
      saved?.actions[0]?.config,
    );
  });

  it('creates a fresh chat before session capture and persists its title helper under that exact parent', async () => {
    const project = randomUUID();
    const sourceAgent = randomUUID();
    const actor = randomUUID();
    const log = { info() {}, debug() {}, warn() {}, error() {} } as any;
    await db.getRepository(ProjectEntity).save({ id: project, name: 'New chat identity', ownerId: actor });
    await db.getRepository(AgentEntity).save({ id: sourceAgent, name: 'New Lilkagent', scopeProjectId: project });
    await db.getRepository(AgentEntity).save({ id: CONVERSATION_TITLER_AGENT_ID, name: 'Titler' });
    await new ProjectHookDefaultsService(db).ensureForLilkagent(sourceAgent, project);
    const repository = new ConversationRepositoryAdapter(db.getRepository(ConversationEntity), log);
    const create = new CreateConversationUseCase(
      log,
      repository,
      { listProjectWorktrees: async () => ({ repositories: [] }), currentSelection: async () => null } as any,
      { assertTarget: async () => {} } as any,
    );
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: (id: string) => db.getRepository(AgentEntity).findOneByOrFail({ id: id as any }) };
    useCase.conversationService = {
      create: (data: any) => create.execute(data),
      queryById: (id: string) => db.getRepository(ConversationEntity).findOneByOrFail({ id: id as any }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    const engine = Object.create(HookLifecycleActionExecutor.prototype) as any;
    engine.dataSource = db;
    engine.moduleRef = { get: () => useCase };
    let mainExecutions = 0;
    let titleExecutions = 0;
    let titlePrompt = '';
    useCase.executeForAgent = async function* (input: any, agent: any) {
      if (agent.id === sourceAgent) mainExecutions++;
      else {
        titleExecutions++;
        titlePrompt = input.userPrompt;
      }
      yield { type: 'text-delta', text: agent.id === sourceAgent ? 'Main answer' : 'Title' };
      return randomUUID();
    };
    const events: any[] = [];
    const sink = new ScopedLifecycleSink(
      db,
      async () => actor,
      (action, event, captured, state) => engine.execute(action, event, captured, state),
      undefined,
      (event) => {
        events.push(event);
      },
      undefined,
      undefined,
      new IdleSkillReviewService(),
    );
    useCase.stableLifecycle = new StableAgentLifecycle(sink);
    const chunks: any[] = [];
    for await (const chunk of useCase.execute({ agentId: sourceAgent, projectId: project, accountUserId: actor, userPrompt: 'Brand-new conversation' }))
      chunks.push(chunk);
    const parentId = chunks.find((chunk) => chunk.type === 'conversation-created').conversationId;
    expect(mainExecutions).toBe(1);
    expect(titleExecutions).toBe(1);
    expect(titlePrompt).toContain(`The conversation id is ${parentId}.`);
    expect(events.find((event) => event.eventName === 'session_end')?.conversationId).toBe(parentId);
    const all = await repository.findAllByProjectId(project as any, { includeChildren: true });
    expect(all).toHaveLength(2);
    expect(all.find((conversation) => conversation.targetId === CONVERSATION_TITLER_AGENT_ID)?.parentConversationId).toBe(parentId);
    expect((await repository.findAllByProjectId(project as any)).map((conversation) => conversation.id)).toEqual([parentId]);
  });

  it('hands deferred DotAgents memory tasks to the executor after resolving the scope', async () => {
    const task = { id: 'extractor', action: 'run_agent_task', prompt: 'Extract facts.' };
    const calls: { tasks: unknown[]; scope: unknown }[] = [];
    const sink = new ScopedLifecycleSink(
      db,
      async () => scope.user,
      async () => ({}),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        run: async (input: { state: Record<string, unknown> }) => ({
          state: { ...input.state, dotAgentsDeferredTasks: [task] },
          deferredTasks: [task],
        }),
      } as never,
      {
        execute: async (tasks, _event, capturedScope) => {
          calls.push({ tasks, scope: capturedScope });
        },
      } as never,
    );

    await sink.execute(event('before'), {});

    expect(calls).toEqual([{ tasks: [task], scope: { user: scope.user, project: scope.project, agent: scope.agent } }]);
  });
});
