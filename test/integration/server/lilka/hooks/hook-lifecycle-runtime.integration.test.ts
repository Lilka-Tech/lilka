import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { ConversationRepositoryAdapter } from '@/server/lilka/conversations/outbound/adapters/conversation.repository.adapter';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ScopedLifecycleSink, type SinkLifecycleEvent } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookReactionDispatchEntity } from '@/server/lilka/hooks/domain/entities/hook-reaction-dispatch.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { IdleSkillReviewService } from '@/server/lilka/hooks/domain/services/idle-skill-review.service';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { RegisteredSkillScriptCatalog } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { decodeCompressionHookResult } from '@/server/lilka/messages/domain/services/compression-hook-selection';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { StableAgentLifecycle } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import {
  GenerateConversationStreamUseCase,
  selectConversationSessionContext,
} from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import type { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import { IMPROVEMENT_MANAGER_AGENT_ID } from '@/server/shared/constants/improvement-manager.constants';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { createLilkaDbHarness, type LilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace, overrideProcessEnv, type TempWorkspace } from '../../../../harnesses/temp-workspace';

const noopLogger = { info() {}, debug() {}, warn() {}, error() {} } as never;

describe('scoped lifecycle sink', () => {
  let dbHarness: LilkaDbHarness;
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
    dbHarness = await createLilkaDbHarness();
  });

  afterAll(() => dbHarness.close());

  it('executes a persisted scoped plan and retains the captured revision through completion', async () => {
    const db = dbHarness.dataSource;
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
        if (runtime.status === 'completed') {
          expect(runtime.provenance).toEqual({
            sourceScope: 'project',
            resolutionReason: 'compose',
            order: 0,
            tieBreak: actionId,
            executor: 'transform',
            failurePolicy: 'stop',
            fallback: null,
          });
        }
      },
    );
    await sink.emit(event('before'));
    await db.getRepository('HookDefinitionEntity').update({ ownerId: scope.project }, { enabled: false });
    await sink.emit(event('after'));
    expect(seen).toEqual([actionId]);
  });

  it('dispatches captured session, turn and cancellation events (model dropped)', async () => {
    const db = dbHarness.dataSource;
    const projectId = randomUUID();
    const userId = randomUUID();
    const agentId = randomUUID();
    const dispatched: string[] = [];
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
        dispatched.push(boundary.eventName ?? `${boundary.boundary}.${boundary.phase}`);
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
    expect(dispatched).toEqual(['session_start', 'agent_message_before', 'run_cancel']);
  });

  it('applies tool input and output patches to the payload passed across the boundary', async () => {
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
    const projectId = randomUUID();
    const userId = randomUUID();
    const compressionActionId = randomUUID();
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
          id: compressionActionId,
          kind: 'transform',
          enabled: true,
          order: 0,
          condition: null,
          config: {
            id: compressionActionId,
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
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
    const workspace = createTempWorkspace('lilka-agents-hook-');
    try {
      workspace.writeFile('.agents/agents.md', 'Use the project checklist.');
      const projectId = randomUUID();
      const rootId = randomUUID();
      const childId = randomUUID();
      await db.getRepository(ProjectEntity).save({
        id: projectId,
        name: 'Instructions',
        localFolderPath: workspace.root,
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
        { context: { cwd: workspace.root, conversationId: rootId } },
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
      workspace.cleanup();
    }
  });

  it('emits context.error without publishing partial context when an Action fails', async () => {
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
    const persisted: Array<{
      traceId: string;
      event: Record<string, unknown>;
    }> = [];
    const writer = new HookLifecycleTraceWriter(db, {
      appendExecutionEvent: async (traceId: string, entry: Record<string, unknown>) => {
        persisted.push({ traceId, event: entry });
      },
    } as unknown as ExecutionTraceService);
    const runId = randomUUID();
    const boundary = { ...event('before'), operationId: runId, runId };
    await writer.record(
      {
        hookExecutionId: 'hook-1',
        actionExecutionId: 'action-execution-1',
        actionId,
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
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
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
    const diagnostics: Array<{ status?: string }> = [];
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
    const db = dbHarness.dataSource;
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
    const db = dbHarness.dataSource;
    const project = randomUUID();
    const sourceAgent = randomUUID();
    const actor = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: project, name: 'New chat identity', ownerId: actor });
    await db.getRepository(AgentEntity).save({ id: sourceAgent, name: 'New Lilkagent', scopeProjectId: project });
    await db.getRepository(AgentEntity).save({ id: CONVERSATION_TITLER_AGENT_ID, name: 'Titler' });
    await new ProjectHookDefaultsService(db).ensureForLilkagent(sourceAgent, project);
    const repository = new ConversationRepositoryAdapter(db.getRepository(ConversationEntity), noopLogger);
    const create = new CreateConversationUseCase(
      noopLogger,
      repository,
      { listProjectWorktrees: async () => ({ repositories: [] }), currentSelection: async () => null } as never,
      { assertTarget: async () => {} } as never,
    );
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as Record<string, unknown>;
    useCase.agentService = { queryAgentById: (id: string) => db.getRepository(AgentEntity).findOneByOrFail({ id: id as never }) };
    useCase.conversationService = {
      create: (data: never) => create.execute(data),
      queryById: (id: string) => db.getRepository(ConversationEntity).findOneByOrFail({ id: id as never }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    const engine = Object.create(HookLifecycleActionExecutor.prototype) as Record<string, unknown>;
    engine.dataSource = db;
    engine.moduleRef = { get: () => useCase };
    let mainExecutions = 0;
    let titleExecutions = 0;
    let titlePrompt = '';
    useCase.executeForAgent = async function* (input: { userPrompt: string }, agent: { id: string }) {
      if (agent.id === sourceAgent) mainExecutions++;
      else {
        titleExecutions++;
        titlePrompt = input.userPrompt;
      }
      yield { type: 'text-delta', text: agent.id === sourceAgent ? 'Main answer' : 'Title' };
      return randomUUID();
    };
    const events: Array<{ eventName?: string; conversationId?: string }> = [];
    const sink = new ScopedLifecycleSink(
      db,
      async () => actor,
      (action, boundaryEvent, captured, state) => (engine as unknown as HookLifecycleActionExecutor).execute(action, boundaryEvent, captured, state),
      undefined,
      (boundaryEvent) => {
        events.push(boundaryEvent);
      },
      undefined,
      undefined,
      new IdleSkillReviewService(),
    );
    useCase.stableLifecycle = new StableAgentLifecycle(sink);
    const chunks: Array<{ type?: string; conversationId?: string }> = [];
    for await (const chunk of (useCase as unknown as GenerateConversationStreamUseCase).execute({
      agentId: sourceAgent,
      projectId: project,
      accountUserId: actor,
      userPrompt: 'Brand-new conversation',
    })) {
      chunks.push(chunk as { type?: string; conversationId?: string });
    }
    const parentId = chunks.find((chunk) => chunk.type === 'conversation-created')?.conversationId;
    expect(mainExecutions).toBe(1);
    expect(titleExecutions).toBe(1);
    expect(titlePrompt).toContain(`The conversation id is ${parentId}.`);
    expect(events.find((entry) => entry.eventName === 'session_end')?.conversationId).toBe(parentId);
    const all = await repository.findAllByProjectId(project as never, { includeChildren: true });
    expect(all).toHaveLength(2);
    expect(all.find((conversation) => conversation.targetId === CONVERSATION_TITLER_AGENT_ID)?.parentConversationId).toBe(parentId);
    expect((await repository.findAllByProjectId(project as never)).map((conversation) => conversation.id)).toEqual([parentId]);
  });

  it('hands deferred DotAgents memory tasks to the executor after resolving the scope', async () => {
    const db = dbHarness.dataSource;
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

describe('production scoped Action adapters', () => {
  const project = randomUUID();
  const user = randomUUID();
  const agent = randomUUID();
  let workspace: TempWorkspace;

  beforeAll(() => {
    workspace = createTempWorkspace('lilka-hook-action-');
  });

  afterAll(() => {
    workspace.cleanup();
  });

  const boundary = {
    boundary: 'run' as const,
    phase: 'before' as const,
    operationId: 'parent-run',
    runId: 'parent-run',
    planRevision: 0,
    projectId: project,
    agentId: agent,
    userId: user,
  };
  const scope = { project, user, agent };

  it('resolves a registered script with a read root without changing its permissions', async () => {
    const restoreEnv = overrideProcessEnv({ LILKA_AGENTS_HOME: workspace.root });
    try {
      const skillId = randomUUID();
      const skillDir = workspace.path('skills', 'registered-skill');
      const scriptPath = workspace.writeFile('skills/registered-skill/run.sh', '#!/bin/sh\nprintf registered\n', { mode: 0o600 });
      const catalog = new RegisteredSkillScriptCatalog(
        {
          getRepository: () => ({
            findOneBy: async () => ({ id: skillId, name: 'registered-skill' }),
          }),
        } as never,
        {
          getSkillScripts: async () => [{ name: 'main', entrypoint: 'run.sh', arguments: [] }],
        } as never,
        { syncToFilesystem: async () => undefined } as never,
      );
      const before = (await stat(scriptPath)).mode & 0o777;
      const resolved = await catalog.resolve(`${skillId}:main`);
      expect(resolved).toEqual({
        argv: ['/bin/sh', await realpath(scriptPath)],
        arguments: [],
        readRoot: skillDir,
      });
      expect((await stat(scriptPath)).mode & 0o777).toBe(before);
    } finally {
      restoreEnv();
    }
  });

  it('runs an Agent Action through the normal child generation entry point', async () => {
    const target = randomUUID();
    const calls: unknown[] = [];
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: {
        getRepository: () => ({
          findOneBy: async () => ({ id: target, scopeProjectId: project }),
        }),
      },
      moduleRef: {
        get: () => ({
          execute: (input: unknown) => {
            calls.push(input);
            return (async function* () {
              yield { type: 'text-delta', text: 'child response' };
            })();
          },
        }),
      },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const result = await executor.execute(
      {
        id,
        applicable: true,
        expression: 'always' as const,
        failurePolicy: { kind: 'stop' as const },
        config: {
          id,
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: target },
          inputTemplate: 'Summarize this run',
          timeoutMs: 1000,
        },
      },
      boundary,
      scope,
      {},
    );
    expect(result.identity).toEqual({ agentId: target });
    expect(calls).toMatchObject([
      {
        agentId: target,
        projectId: project,
        accountUserId: user,
        lifecycleTrigger: 'child',
        parentRunId: 'parent-run',
        hookActionPath: [agent, target],
      },
    ]);
  });

  it('stops a saved Agent Action when an Engine disappears before child execution', async () => {
    const target = randomUUID();
    const removedEngine = randomUUID();
    const retainedEngine = randomUUID();
    const calls: unknown[] = [];
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: {
        getRepository: (entity: unknown) => {
          if (entity === AgentEntity) {
            return {
              findOneBy: async () => ({
                id: target,
                scopeProjectId: project,
                executionSequence: [
                  { type: 'model', id: removedEngine },
                  { type: 'model', id: retainedEngine },
                ],
              }),
            };
          }
          if (entity === ModelEntity) return { exist: async ({ where }: { where: { id: string } }) => where.id === retainedEngine };
          throw new Error('Unexpected repository');
        },
      },
      moduleRef: { get: () => ({ execute: (input: unknown) => calls.push(input) }) },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    await expect(
      executor.execute(
        {
          id,
          applicable: true,
          expression: 'always',
          failurePolicy: { kind: 'stop' },
          config: {
            id,
            kind: 'agent',
            enabled: true,
            order: 0,
            condition: null,
            agent: { type: 'agent', id: target },
            inputTemplate: 'do',
            timeoutMs: 1000,
          },
        },
        boundary,
        scope,
        {},
      ),
    ).rejects.toThrow('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
    expect(calls).toEqual([]);
  });

  it('injects child Agent output into the context sent to the parent model', async () => {
    const target = randomUUID();
    const content = new HookContentStore();
    const action = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content,
      dataSource: {
        getRepository: () => ({
          findOneBy: async () => ({ id: target, scopeProjectId: project }),
        }),
      },
      moduleRef: {
        get: () => ({
          execute: () =>
            (async function* () {
              yield {
                type: 'text-delta',
                text: 'Relevant fact from selected Engine',
              };
            })(),
        }),
      },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const config = {
      id,
      kind: 'agent' as const,
      enabled: true,
      order: 0,
      condition: null,
      agent: { type: 'agent' as const, id: target },
      inputTemplate: 'Create context',
      timeoutMs: 1000,
    };
    const sink = {
      execute: async (event: typeof boundary & { operationKind?: string }, state: Record<string, unknown>) => {
        if (event.phase !== 'before') return state;
        const result = await action.execute(
          {
            id,
            applicable: true,
            expression: 'always',
            failurePolicy: { kind: 'stop' },
            config,
          },
          event,
          scope,
          state,
        );
        const reference = (result.effects?.[0] as { contentRef: string }).contentRef;
        return {
          context: {
            ...(state.context as object),
            orderedRefs: [{ section: 'memory', contentRef: reference }],
          },
        };
      },
    };
    const plan = await new ScopedConversationContextPlanExecutor(sink as never, content).execute({
      conversationId: randomUUID(),
      projectId: project,
      agentId: agent,
      prompt: 'Question',
      generationRunId: 'parent-run',
    });
    expect(plan.turnContext).toBe('Relevant fact from selected Engine');
  });

  it('passes the source history to a configured Agent compressor and accepts its summary', async () => {
    const target = randomUUID();
    const content = new HookContentStore();
    let childPrompt = '';
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content,
      dataSource: { getRepository: () => ({ findOneBy: async () => ({ id: target, scopeProjectId: project }) }) },
      moduleRef: {
        get: () => ({
          execute: (input: { userPrompt: string }) => {
            childPrompt = input.userPrompt;
            return (async function* () {
              yield { type: 'text-delta', text: 'Keep the decision.' };
            })();
          },
        }),
      },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const result = await executor.execute(
      {
        id,
        applicable: true,
        expression: 'always',
        failurePolicy: { kind: 'stop' },
        config: {
          id,
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: target },
          inputTemplate: 'Summarize decisions',
          timeoutMs: 1000,
        },
      },
      { ...boundary, boundary: 'context', operationKind: 'compression' },
      scope,
      { context: { sourceText: 'User chose option A.' } },
    );
    expect(childPrompt).toContain('User chose option A.');
    const reference = (result.effects?.[0] as { contentRef: string }).contentRef;
    expect(decodeCompressionHookResult(content.take(reference))).toBe('Keep the decision.');
  });

  it('executes only the registered script through the bounded process adapter', async () => {
    const scriptPath = workspace.writeFile('registered.sh', '#!/bin/sh\nprintf executed > "$1"\nread input\nprintf "Context from script: %s" "$input"\n', {
      mode: 0o700,
    });
    const markerPath = workspace.path('executed.txt');
    const reference = `${randomUUID()}:main`;
    let allowedReads: string[] = [];
    const content = new HookContentStore();
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content,
      scripts: {
        registration: async () => ({
          skill: { originProjectId: project },
          script: { arguments: [{ required: true, type: 'string' }] },
        }),
        resolve: async () => ({
          argv: [scriptPath],
          arguments: [{ required: true, type: 'string' }],
          readRoot: workspace.root,
        }),
      },
      worktrees: {
        listProjectWorktrees: async () => ({ workspacePath: workspace.root }),
      },
      safety: {
        sandboxProcess: (_cwd: string, _denied: string[], reads: string[]) => {
          allowedReads = reads;
          return { shell: '/bin/sh', args: [], env: {} };
        },
      },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const action = {
      id,
      applicable: true,
      expression: 'always',
      failurePolicy: { kind: 'stop' },
      config: {
        id,
        kind: 'script' as const,
        enabled: true,
        order: 0,
        condition: null,
        script: { type: 'script' as const, id: reference },
        args: [markerPath],
        timeoutMs: 1000,
        outputLimit: 1024,
      },
    };
    await executor.execute(action, boundary, scope, {});
    expect(await readFile(markerPath, 'utf8')).toBe('executed');
    expect(allowedReads).toEqual([workspace.root]);
    const result = await executor.execute(action, { ...boundary, boundary: 'context', operationKind: 'assembly' }, scope, { context: { query: 'Question' } });
    const outputReference = (result.effects?.[0] as { contentRef: string }).contentRef;
    const plan = await new ScopedConversationContextPlanExecutor(
      {
        execute: async (event: { phase: string }, state: Record<string, unknown>) =>
          event.phase === 'before' ? { context: { ...(state.context as object), orderedRefs: [{ section: 'memory', contentRef: outputReference }] } } : state,
      } as never,
      content,
    ).execute({ conversationId: randomUUID(), projectId: project, agentId: agent, prompt: 'Question' });
    expect(plan.turnContext).toBe('Context from script: Question');
  });

  it('applies stable Tool Hooks to an ACP native filesystem request', async () => {
    const safePath = workspace.writeFile('safe.txt', 'raw content');
    const phases: string[] = [];
    const sink = {
      execute: async (event: { phase: string }) => {
        phases.push(event.phase);
        return event.phase === 'before' ? { toolInput: { path: safePath } } : { toolOutput: { output: { content: 'patched content' } } };
      },
    };
    const adapter = Object.assign(Object.create(AcpStreamAdapter.prototype), {
      moduleRef: { get: () => sink },
      fileValidator: { validatePath: async (path: string) => path },
      logger: { warn() {} },
    }) as AcpStreamAdapter;
    let response: unknown;
    await (adapter as unknown as { handleIncomingClientRequest: (...args: unknown[]) => Promise<void> }).handleIncomingClientRequest(
      {
        id: 1,
        method: 'fs/read_text_file',
        params: { path: workspace.path('unsafe.txt') },
      },
      {
        clientCapabilities: { fs: { readTextFile: true } },
        workspaceCwd: workspace.root,
        projectId: project,
        agentId: agent,
        generationRunId: 'run-native',
        terminals: new Map(),
      },
      (_id: number, value: unknown) => {
        response = value;
      },
      () => {
        throw new Error('unexpected method rejection');
      },
      () => {
        throw new Error('unexpected tool failure');
      },
    );
    expect(response).toEqual({ content: 'patched content' });
    expect(phases).toEqual(['before', 'after']);
  });

  it('keeps a side-chat inherited snapshot when later Hook instructions are available', () => {
    expect(
      selectConversationSessionContext({
        inherited: 'parent transcript',
        persisted: 'parent transcript',
        hookInstructions: 'new AGENTS.md',
      }),
    ).toBe('parent transcript');
    expect(
      selectConversationSessionContext({
        persisted: 'old instructions',
        hookInstructions: 'new AGENTS.md',
      }),
    ).toBe('new AGENTS.md');
    expect(
      selectConversationSessionContext({
        persisted: 'old instructions',
        hookInstructions: null,
      }),
    ).toBeNull();
  });
});

describe('specialized agent preflight before Hook agent execution', () => {
  const project = randomUUID();
  const scope = { user: randomUUID(), project, agent: randomUUID() };
  const compressionProfile = { version: 1, outputContract: { id: 'context-compression', version: 1 } };
  const toolProfile = {
    version: 1,
    outputContract: { id: 'context-compression', version: 1 },
    response: {
      source: { kind: 'tool.result', toolRef: 'context-compress-http', match: 'same-run-and-input-digest', ambiguity: 'reject' },
      decode: 'json',
      data: { op: 'object', fields: { summary: { op: 'path', path: '/summary' } } },
    },
  };

  let dbHarness: LilkaDbHarness;

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness();
  });

  afterAll(() => dbHarness.close());

  async function createAgent(fields: Partial<AgentEntity>) {
    return dbHarness.dataSource
      .getRepository(AgentEntity)
      .save({ name: `agent-${randomUUID()}`, scopeProjectId: project, ...fields } as never) as Promise<AgentEntity>;
  }

  function run(agentId: string, config: { engineSource?: 'agent' | 'conversation' }, operationKind: 'compression' | undefined = 'compression') {
    const execute = mock(() =>
      (async function* () {
        yield { type: 'text-delta', text: 'Kept summary.' };
      })(),
    );
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      content: new HookContentStore(),
      dataSource: dbHarness.dataSource,
      moduleRef: { get: () => ({ execute }) },
    }) as HookLifecycleActionExecutor;
    const id = randomUUID();
    const result = executor.execute(
      {
        id,
        applicable: true,
        expression: 'always',
        failurePolicy: { kind: 'stop' },
        config: {
          id,
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: agentId },
          inputTemplate: 'Summarize',
          timeoutMs: 1000,
          ...config,
        },
      },
      { boundary: 'context', phase: 'before', operationId: 'op', planRevision: 0, ...(operationKind ? { operationKind } : {}) },
      scope,
      { context: { sourceText: 'Long source text to compress.' } },
    );
    return { result, execute };
  }

  it('persists and reloads ioProfile as simple-json, null for legacy agents', async () => {
    const specialized = await createAgent({ ioProfile: toolProfile as never });
    const legacy = await createAgent({});
    const repository = dbHarness.dataSource.getRepository(AgentEntity);
    expect((await repository.findOneByOrFail({ id: specialized.id })).ioProfile).toEqual(toolProfile as never);
    expect((await repository.findOneByOrFail({ id: legacy.id })).ioProfile ?? null).toBeNull();
  });

  it('blocks a specialized agent without engine sequence before any child run starts', async () => {
    const agent = await createAgent({ ioProfile: compressionProfile as never, executionSequence: [] });
    const { result, execute } = run(agent.id, { engineSource: 'agent' });
    await expect(result).rejects.toThrow('ENGINE_SEQUENCE_EMPTY');
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs the same agent when the hook explicitly borrows the conversation engine', async () => {
    const agent = await createAgent({ ioProfile: compressionProfile as never, executionSequence: [] });
    const { result, execute } = run(agent.id, { engineSource: 'conversation' });
    await result;
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('runs a specialized agent with an existing ACP engine and blocks it once the provider is removed', async () => {
    const db = dbHarness.dataSource;
    const provider = await db.getRepository(AcpProviderEntity).save({ name: 'provider', command: 'acp' } as never);
    const agent = await createAgent({
      ioProfile: compressionProfile as never,
      executionSequence: [{ type: 'acp', id: (provider as AcpProviderEntity).id }] as never,
    });
    const ready = run(agent.id, { engineSource: 'agent' });
    await ready.result;
    expect(ready.execute).toHaveBeenCalledTimes(1);
    await db.getRepository(AcpProviderEntity).delete({ id: (provider as AcpProviderEntity).id });
    const blocked = run(agent.id, { engineSource: 'agent' });
    await expect(blocked.result).rejects.toThrow('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
    expect(blocked.execute).not.toHaveBeenCalled();
  });

  it('rejects a contract that is not the one the compression consumer applies', async () => {
    const agent = await createAgent({ ioProfile: { version: 1, outputContract: { id: 'document-summary', version: 1 } } as never });
    const { result, execute } = run(agent.id, { engineSource: 'conversation' });
    await expect(result).rejects.toThrow('CONTRACT_MISMATCH');
    expect(execute).not.toHaveBeenCalled();
  });

  it('requires the tool.result tool grant and blocks tool agents on the borrowed compression engine', async () => {
    const db = dbHarness.dataSource;
    const provider = await db.getRepository(AcpProviderEntity).save({ name: 'provider-2', command: 'acp' } as never);
    const agent = await createAgent({ ioProfile: toolProfile as never, executionSequence: [{ type: 'acp', id: (provider as AcpProviderEntity).id }] as never });
    const missing = run(agent.id, { engineSource: 'agent' });
    await expect(missing.result).rejects.toThrow('TOOL_NOT_GRANTED');

    const tool = await db.getRepository(ToolEntity).save({
      name: 'HTTP compress',
      description: 'd',
      source: 'custom',
      parametersSchema: {},
      kind: 'custom',
      projectId: project,
      ref: 'context-compress-http',
      runtimeName: 'context_compress_http',
    } as never);
    await db.getRepository(ToolCallPermissionEntity).save({ agentId: agent.id, kind: ToolCallPermissionKind.TOOL, toolId: (tool as ToolEntity).id } as never);
    const ready = run(agent.id, { engineSource: 'agent' });
    await ready.result;
    expect(ready.execute).toHaveBeenCalledTimes(1);

    const borrowed = run(agent.id, { engineSource: 'conversation' });
    await expect(borrowed.result).rejects.toThrow('ENGINE_SOURCE_TOOLS_DENIED');
    expect(borrowed.execute).not.toHaveBeenCalled();
  });

  it('keeps legacy agents (no ioProfile, no sequence) executable', async () => {
    const agent = await createAgent({ executionSequence: [] });
    const { result, execute } = run(agent.id, { engineSource: 'agent' });
    await result;
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('idle project skill review lifecycle', () => {
  let dbHarness: LilkaDbHarness;
  let idle: IdleSkillReviewService;
  let sink: ScopedLifecycleSink;
  let actionId: string;
  let definitionId: string;
  let activeUser: string;
  const scope = { user: randomUUID(), project: randomUUID(), agent: randomUUID() };
  let calls: Array<{ scope: unknown; input: unknown; event: SinkLifecycleEvent }>;
  const event = (runId = 'run-1'): SinkLifecycleEvent => ({
    boundary: 'run',
    phase: 'after',
    runId,
    operationId: runId,
    planRevision: 0,
    userId: scope.user,
    projectId: scope.project,
    agentId: scope.agent,
    conversationId: 'conversation-1',
    userMessageCount: 1,
  });

  beforeEach(async () => {
    dbHarness = await createLilkaDbHarness({
      entities: [HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity],
    });
    const db = dbHarness.dataSource;
    await db.query('CREATE TABLE project_entity (id varchar PRIMARY KEY)');
    await db.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, scopeProjectId varchar)');
    await db.query('INSERT INTO project_entity VALUES (?)', [scope.project]);
    await db.query('INSERT INTO agent_entity VALUES (?, ?)', [scope.agent, scope.project]);
    actionId = randomUUID();
    const definition = await new HookConfigurationRepository(db).createDefinition(
      { ownerType: 'agent', ownerId: scope.agent, event: 'session_end', resolution: 'compose', enabled: true, order: 0, revision: 1 },
      [
        {
          id: actionId,
          kind: 'agent',
          enabled: true,
          order: 0,
          revision: 1,
          config: {
            id: actionId,
            kind: 'agent',
            enabled: true,
            order: 0,
            condition: null,
            agent: { type: 'agent', id: IMPROVEMENT_MANAGER_AGENT_ID },
            inputTemplate: 'Organize skills',
            memoryScope: 'project',
            timeoutMs: 180_000,
          },
          failurePolicy: { kind: 'continue' },
        },
      ],
    );
    definitionId = definition.id;
    idle = new IdleSkillReviewService();
    calls = [];
    activeUser = scope.user;
    sink = new ScopedLifecycleSink(
      db,
      async (preferred) => preferred ?? activeUser,
      async (action, boundary, owner) => {
        calls.push({ scope: owner, input: action.config.inputTemplate, event: boundary });
        return {};
      },
      undefined,
      undefined,
      undefined,
      undefined,
      idle,
    );
  });

  afterEach(async () => {
    idle.clear();
    await dbHarness.close();
  });

  it('defers a single-message review, replaces repeated closures, and uses the latest config', async () => {
    const db = dbHarness.dataSource;
    await sink.emit(event());
    await sink.emit(event('run-2'));
    expect(calls).toEqual([]);
    const row = await db.getRepository(HookActionEntity).findOneByOrFail({ id: actionId });
    await db.getRepository(HookActionEntity).update(actionId, { config: { ...row.config, inputTemplate: 'Updated review' } as never });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.scope).toEqual(scope);
    expect(calls[0]!.input).toBe('Updated review');
    expect(calls[0]!.event.runId).toBe('skill-review:run-2');
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });

  it('preserves distinct conversations in the same project', async () => {
    await sink.emit(event());
    await sink.emit({ ...event('run-2'), conversationId: 'conversation-2' });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls.map((call) => call.event.conversationId)).toEqual(['conversation-1', 'conversation-2']);
  });

  it('accepts a global source agent while keeping the project context', async () => {
    await sink.emit(event());
    await dbHarness.dataSource.query('UPDATE agent_entity SET scopeProjectId = NULL WHERE id = ?', [scope.agent]);
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });

  it('does not retain a live-run blocker when session capture fails', async () => {
    await sink.emit(event());
    const failing = new ScopedLifecycleSink(
      dbHarness.dataSource,
      async () => {
        throw new Error('SETTINGS_UNAVAILABLE');
      },
      async () => ({}),
      undefined,
      undefined,
      undefined,
      undefined,
      idle,
    );
    await expect(failing.emit({ ...event('failed-run'), phase: 'before' })).rejects.toThrow('SETTINGS_UNAVAILABLE');
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });

  it('rechecks a disabled hook rather than executing its old snapshot', async () => {
    await sink.emit(event());
    await dbHarness.dataSource.getRepository(HookDefinitionEntity).update(definitionId, { enabled: false });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
  });

  it('discards pending review after an account change', async () => {
    await sink.emit(event());
    activeUser = randomUUID();
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
  });

  it('discards pending review when its agent leaves the owning project', async () => {
    await sink.emit(event());
    await dbHarness.dataSource.query('UPDATE agent_entity SET scopeProjectId = ? WHERE id = ?', [randomUUID(), scope.agent]);
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
  });

  it('does not launch the model during a new active conversation run', async () => {
    await sink.emit(event());
    await sink.emit({ ...event('run-2'), phase: 'before' });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
    await sink.emit(event('run-2'));
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });
});

describe('event Hook runtime', () => {
  let dbHarness: LilkaDbHarness;

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness();
  });

  afterAll(() => dbHarness.close());

  it('fires an event trigger through persisted condition, Action, task dispatch and trace provenance', async () => {
    const db = dbHarness.dataSource;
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
      noopLogger,
      new TriggerRepository(noopLogger, db.getRepository(TriggerEntity)),
      { createAgentTask, executeSafely } as never,
      { assertRunnable: async () => {} } as never,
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

describe('scheduled Hook runtime', () => {
  let dbHarness: LilkaDbHarness;

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness();
  });

  afterAll(() => dbHarness.close());

  it('fires a Cron trigger through persisted condition, Action, task dispatch and trace provenance', async () => {
    const db = dbHarness.dataSource;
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
        type: TriggerType.CRON,
        name: 'scheduled action',
        cronExpression: '* * * * *',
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
        condition: { op: 'eq', path: 'trigger.kind', value: 'schedule' },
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
            transform: { type: 'transform', id: 'scheduled-test' },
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
        return { effects: [{ type: 'run.metadata.patch' as const, patch: [{ op: 'add' as const, path: '/scheduled', value: true }] }] };
      },
      (runtime, boundary) => writer.record(runtime, boundary),
      (boundary) => writer.flush(boundary),
    );
    const lifecycle = new StableAgentLifecycle(sink);
    const createAgentTask = mock(async () => [{ id: 'scheduled-task' }, null] as const);
    const executeSafely = mock(() => {});
    const cron = new FireCronTriggerUseCase(
      noopLogger,
      new TriggerRepository(noopLogger, db.getRepository(TriggerEntity)),
      { createAgentTask, executeSafely } as never,
      {} as never,
      {} as never,
      {} as never,
      { assertRunnable: async () => {} } as never,
      undefined,
      undefined,
      lifecycle,
    );
    await cron.handle({ subscriberId: trigger.id, cronExpression: '* * * * *' });
    expect(executed).toEqual([actionId]);
    expect(createAgentTask).toHaveBeenCalledTimes(1);
    expect(executeSafely).toHaveBeenCalledWith('scheduled-task');
    const [trace] = await db.getRepository(ExecutionTraceEntity).findBy({ projectId });
    expect(trace?.generationRunId).toBeDefined();
    const events = await persisted.findBy({ traceId: trace!.id });
    expect(events.map((item) => item.type)).toEqual(['hook.action.started', 'hook.action.completed', 'hook.action.skipped']);
    expect(events.find((item) => item.type === 'hook.action.completed')?.payload).toMatchObject({
      actionId,
      event: 'session_start',
      trigger: { kind: 'schedule', id: trigger.id },
      condition: { matched: true },
      effectTypes: ['run.metadata.patch'],
      sourceScope: 'project',
      executor: 'transform',
      failurePolicy: 'stop',
    });
    expect(events.find((item) => item.type === 'hook.action.skipped')?.payload).toMatchObject({
      actionId: skippedActionId,
      condition: { matched: false },
      trigger: { kind: 'schedule', id: trigger.id },
    });
  });
});
