import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { SessionReadCache } from '@/server/lilka/hooks/application/runtime/session-read-cache';
import { DotAgentsMemoryHooksService } from '@/server/lilka/hooks/application/services/dotagents-memory-hooks.service';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { DotAgentsMemoryScopeService } from '@/server/lilka/memories/domain/services/dotagents-memory-scope.service';
import type { MemoryContextContract } from '@/server/lilka/messages/domain/contracts/memory-context.contract';
import { ConversationContextHookService } from '@/server/lilka/messages/domain/services/conversation-context-hook.service';
import { DotAgentsMemoryHookRuntime } from '@/server/lilka/messages/domain/services/dotagents-memory-hook-runtime.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { createLilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';

it('isolates retrieval per station even when the same agent and captured hook plan are reused', async () => {
  const harness = await createLilkaDbHarness();
  const db = harness.dataSource;
  try {
    const user = randomUUID();
    const projectId = randomUUID();
    const agentId = randomUUID();
    const input = { projectId, agentId, taskId: randomUUID(), generationRunId: randomUUID(), prompt: 'lookup' };
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project', ownerId: user });
    await db.getRepository(AgentEntity).save({ id: agentId, name: 'Shared agent', scopeProjectId: projectId, injectKnowledgeContext: true });
    await db.getRepository(HistorySettingEntity).save({
      principalId: user,
      scopeType: 'project',
      scopeId: projectId,
      deviceId: 'fixture',
      chroniclesEnabled: true,
      policy: {},
      rules: [],
      enabledAfter: new Date(0),
    });
    await db.getRepository(ChronicleEntity).save({
      scopeType: MemoryStoreScopeType.PROJECT,
      scopeId: projectId,
      localDate: '2026-12-29',
      revision: 1,
      summary: 'PROJECT_HISTORY',
      sources: [],
      batchId: 'batch',
      taskId: input.taskId,
      agencyVersion: '1',
      promptVersion: '1',
    });
    await new HookConfigurationRepository(db).createDefinition(
      { ownerType: 'agent', ownerId: agentId, event: 'user_message_before', resolution: 'compose', enabled: true, order: 0, revision: 1 },
      ['user-memory', 'project-memory', 'project-chronicles', 'knowledge', 'vector', 'file'].map((source, order) => {
        const action = { id: randomUUID(), kind: 'retrieval', enabled: true, order, condition: null } as const;
        return {
          ...action,
          config: { ...action, source: { type: 'retrieval' as const, id: source }, queryTemplate: '{{prompt}}', limit: 5 },
          failurePolicy: { kind: 'stop' as const },
        };
      }),
    );
    const content = new HookContentStore();
    const memory = mock(async (request: Parameters<MemoryContextContract['buildContext']>[0]) => ({
      userMemory: request.userProfileId ? { entries: [{ content: 'USER_NOTE' }] } : undefined,
      projectMemory: request.projectId ? { entries: [{ content: 'PROJECT_NOTE' }] } : undefined,
    }));
    const knowledge = mock(async () => 'KNOWLEDGE_NOTE');
    const settings = mock(async () => ({ id: user }));
    const actions = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: db,
      moduleRef: { get: () => ({ getOrCreateDefault: settings }) },
      content,
      memories: { buildContext: memory },
      knowledge: { buildContext: knowledge },
      files: { readText: async () => 'FILE_NOTE' },
    }) as HookLifecycleActionExecutor;
    const sink = new ScopedLifecycleSink(db, async () => user, actions.execute.bind(actions));
    const hooks = new ConversationContextHookService(new ScopedConversationContextPlanExecutor(sink, content));
    const denied = { userMemory: false, projectMemory: false, knowledge: false };
    const none = await hooks.capture({ ...input, stationHarness: denied });
    expect(none.turnContext).toBe('FILE_NOTE');
    expect(none.hasKnowledge).toBe(false);
    expect(memory).not.toHaveBeenCalled();
    expect(settings).not.toHaveBeenCalled();
    expect(knowledge).not.toHaveBeenCalled();

    const [personal, project] = await Promise.all([
      hooks.capture({ ...input, stationHarness: { ...denied, userMemory: true } }),
      hooks.capture({ ...input, stationHarness: { ...denied, projectMemory: true, knowledge: true } }),
    ]);
    expect(personal.turnContext).toContain('USER_NOTE');
    expect(personal.turnContext).not.toContain('PROJECT_');
    expect(personal.hasKnowledge).toBe(false);
    expect(project.turnContext).not.toContain('USER_NOTE');
    expect(project.turnContext).toContain('PROJECT_NOTE');
    expect(project.turnContext).toContain('PROJECT_HISTORY');
    expect(project.hasKnowledge).toBe(true);
    expect(knowledge).toHaveBeenCalledTimes(2);
    expect(memory).toHaveBeenCalledTimes(2);
    for (const [request] of memory.mock.calls) expect(request).toMatchObject({ retrieval: true, respectScopeInjection: true });

    const legacy = await hooks.capture(input);
    expect(legacy.turnContext).toContain('USER_NOTE');
    expect(legacy.turnContext).toContain('PROJECT_NOTE');
    expect(legacy.turnContext).toContain('PROJECT_HISTORY');
    expect(legacy.hasKnowledge).toBe(true);
    expect(memory.mock.calls.at(-1)?.[0].respectScopeInjection).not.toBe(true);

    await db.getRepository(ProjectEntity).update(projectId, { injectMemoryContext: false });
    await db.getRepository(AgentEntity).update(agentId, { injectKnowledgeContext: false });
    const restricted = await hooks.capture({ ...input, stationHarness: { knowledge: true, projectMemory: true } });
    expect(restricted.turnContext).not.toContain('PROJECT_HISTORY');
    expect(restricted.hasKnowledge).toBe(false);
    expect((await hooks.capture(input)).turnContext).toContain('PROJECT_HISTORY');
  } finally {
    await harness.close();
  }
});

it('filters portable hierarchy roots before injection and omits unscoped mixed hook sections for a restricted station', async () => {
  using workspace = createTempWorkspace('station-hook-hierarchy');
  workspace.writeFile('project/hooks/memory.yaml', 'hooks:\n  SessionStart:\n    - id: baseline\n      action: inject_hierarchy\n');
  workspace.writeFile('user/agents.md', 'GENERAL_INSTRUCTIONS');
  workspace.writeFile('user/memories/brief.md', 'USER_BRIEF');
  workspace.writeFile('project/memories/brief.md', 'PROJECT_BRIEF');
  const scope = new DotAgentsMemoryScopeService();
  scope.rootsForProject = async () => [
    { scope: 'project', root: workspace.path('project') },
    { scope: 'user', root: workspace.path('user') },
  ];
  const runtime = new DotAgentsMemoryHookRuntime(
    { findById: async () => ({ id: 'project' }) } as never,
    scope,
    new DotAgentsMemoryHooksService(),
    {} as never,
    new SessionReadCache(),
    {} as never,
  );
  const sink = new ScopedLifecycleSink(
    { getRepository: () => ({ find: async () => [] }) } as never,
    async () => 'user',
    async () => ({}),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    runtime,
  );
  sink.drainSessionStartContext = () => [
    { section: 'memory', content: 'MIXED_USER_AND_PROJECT' },
    { section: 'knowledge', content: 'BUFFERED_KNOWLEDGE' },
  ];
  const hooks = new ConversationContextHookService(new ScopedConversationContextPlanExecutor(sink, new HookContentStore()));
  const input = { projectId: 'project', taskId: 'task', agentId: 'shared', prompt: 'read' };
  const project = await hooks.capture({ ...input, stationHarness: { userMemory: false, knowledge: false } });
  expect(project.instructions).toContain('GENERAL_INSTRUCTIONS');
  expect(project.instructions).toContain('PROJECT_BRIEF');
  expect(project.instructions).not.toContain('USER_BRIEF');
  expect(project.turnContext).toBeNull();
  expect(project.hasKnowledge).toBe(false);
  const personal = await hooks.capture({ ...input, stationHarness: { projectMemory: false } });
  expect(personal.instructions).toContain('USER_BRIEF');
  expect(personal.instructions).not.toContain('PROJECT_BRIEF');
  expect(personal.turnContext).toBe('BUFFERED_KNOWLEDGE');
  expect((await hooks.capture(input)).turnContext).toContain('MIXED_USER_AND_PROJECT');
});

it('intersects explicit delegated memory with the station before building a child prompt', async () => {
  const memory = mock(async () => ({
    userMemory: { entries: [{ content: 'PRIVATE' }] },
    projectMemory: { entries: [{ content: 'SHARED' }] },
  }));
  const create = mock(async (_request: { input: string }) => ({ task: { id: 'child' } }));
  const actions = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
    dataSource: { getRepository: () => ({ findOneBy: async () => ({ id: 'agency' }) }) },
    moduleRef: { get: () => ({ execute: create }) },
    memories: { buildContext: memory },
  }) as HookLifecycleActionExecutor;
  const config = {
    id: randomUUID(),
    kind: 'agency',
    enabled: true,
    order: 0,
    agency: { type: 'agency', id: 'agency' },
    inputTemplate: 'Review',
    memoryScope: 'both',
    awaitResult: false,
    timeoutMs: 1000,
  };
  const action = { id: config.id, applicable: true, expression: 'always', failurePolicy: { kind: 'stop' }, config };
  const event = { boundary: 'context', phase: 'before', operationKind: 'assembly', operationId: 'assembly', planRevision: 0 } as const;
  const scope = { user: 'user', project: 'project', agent: 'shared' };
  await actions.execute(action, { ...event, stationHarness: { userMemory: false, projectMemory: false } }, scope, {});
  expect(memory).not.toHaveBeenCalled();
  expect(create.mock.calls[0]![0].input).toBe('Review');
  await actions.execute(action, { ...event, stationHarness: { userMemory: false } }, scope, {});
  expect(memory).toHaveBeenCalledWith({ userProfileId: null, projectId: 'project', query: 'Review' });
  expect(create.mock.calls[1]![0].input).toContain('SHARED');
  expect(create.mock.calls[1]![0].input).not.toContain('PRIVATE');
});
