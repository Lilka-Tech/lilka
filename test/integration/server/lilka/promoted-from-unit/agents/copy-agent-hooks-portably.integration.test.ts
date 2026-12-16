import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AgentRuntimeInspector } from '@/server/lilka/agents/application/services/agent-runtime-inspection.service';
import { CopyAgentToProjectUseCase } from '@/server/lilka/agents/domain/use-cases/copy-agent-to-project.use-case';
import { HookActionEntity, HookConfigurationRepository, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { emptyDecisionGraphFallback } from '../../../../../utils/decision-graph.fixture';

describe('copy Agent Hooks portably', () => {
  let db: DataSource;
  let hooks: HookConfigurationRepository;
  const sourceProjectId = randomUUID();
  const targetProjectId = randomUUID();
  const sourceId = randomUUID();
  const targetId = randomUUID();
  const mappedToolSourceId = randomUUID();
  const mappedToolTargetId = randomUUID();
  const missingAgentId = randomUUID();
  const source = { id: sourceId, scopeProjectId: sourceProjectId } as never;
  const copy = { id: targetId } as never;

  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity],
    }).initialize();
    hooks = new HookConfigurationRepository(db);
  });
  afterEach(() => db.destroy());

  const action = (config: Record<string, unknown>, order = 0, failurePolicy: Record<string, unknown> = { kind: 'continue' }) => ({
    id: config.id as string,
    kind: config.kind as any,
    enabled: true,
    order,
    condition: null,
    config: config as any,
    failurePolicy: failurePolicy as any,
    revision: 1,
  });
  const createHook = (ownerType: 'agent' | 'project' | 'user', ownerId: string, actions: ReturnType<typeof action>[], enabled = true) =>
    hooks.createDefinition(
      { ownerType, ownerId, event: 'tool_calling_after', resolution: 'compose', enabled, order: 7, condition: null, revision: 3, migrationSource: null },
      actions,
    );
  const useCase = () =>
    new CopyAgentToProjectUseCase(
      { info: () => undefined } as never,
      {} as never,
      {} as never,
      undefined,
      {
        findMappedHarnessRef: async (_projectId: string, type: string, id: string) =>
          type === 'tool' && id === mappedToolSourceId ? 'tool:portable-shell' : null,
        resolveMappedLocalId: async (_projectId: string, ref: string) => (ref === 'tool:portable-shell' ? mappedToolTargetId : null),
      } as never,
      undefined,
      db,
    );
  const copyHooks = (instance: CopyAgentToProjectUseCase) =>
    (instance as unknown as { copyAgentHooks(source: never, copy: never, targetProjectId: string): Promise<any> }).copyAgentHooks(
      source,
      copy,
      targetProjectId,
    );

  it('copies only Agent-owned Hooks and reports omitted scopes', async () => {
    await createHook('agent', sourceId, [
      action({
        id: randomUUID(),
        kind: 'transform',
        enabled: true,
        order: 0,
        condition: null,
        transform: { type: 'transform', id: 'memory-extraction' },
        config: { scope: 'project' },
      }),
    ]);
    await createHook('project', sourceProjectId, []);
    await createHook('user', randomUUID(), []);
    expect(await copyHooks(useCase())).toMatchObject({ copied: 1, omittedScopes: ['project', 'user'] });
    expect(await hooks.listForOwner('agent', targetId)).toHaveLength(1);
  });

  it('remaps a self Agent reference to the copied Agent', async () => {
    await createHook('agent', sourceId, [
      action({
        id: randomUUID(),
        kind: 'agent',
        enabled: true,
        order: 0,
        condition: null,
        agent: { type: 'agent', id: sourceId },
        inputTemplate: 'x',
        timeoutMs: 1000,
      }),
    ]);
    const report = await copyHooks(useCase());
    const copied = await hooks.listForOwner('agent', targetId);
    expect((copied[0]!.actions[0]!.config as any).agent.id).toBe(targetId);
    expect(report.remappedReferences).toContainEqual({ sourceId, targetId });
  });

  it('remaps a portable Tool binding in the target Project', async () => {
    await createHook('agent', sourceId, [
      action({ id: randomUUID(), kind: 'tool', enabled: true, order: 0, condition: null, tool: { type: 'tool', id: mappedToolSourceId }, inputTemplate: '{}' }),
    ]);
    await copyHooks(useCase());
    expect(((await hooks.listForOwner('agent', targetId))[0]!.actions[0]!.config as any).tool.id).toBe(mappedToolTargetId);
  });

  it('disables an unresolved local reference and reports it', async () => {
    await createHook('agent', sourceId, [
      action({
        id: randomUUID(),
        kind: 'agent',
        enabled: true,
        order: 0,
        condition: null,
        agent: { type: 'agent', id: missingAgentId },
        inputTemplate: 'x',
        timeoutMs: 1000,
      }),
    ]);
    expect(await copyHooks(useCase())).toMatchObject({ disabled: 1 });
    expect((await hooks.listForOwner('agent', targetId))[0]!.actions[0]).toMatchObject({ enabled: false, config: { enabled: false } });
  });

  it('preserves Hook condition, order, resolution, and enabled state', async () => {
    await hooks.createDefinition(
      {
        ownerType: 'agent',
        ownerId: sourceId,
        event: 'context_compression_before',
        resolution: 'override',
        enabled: false,
        order: 9,
        condition: { op: 'exists', path: 'trigger.kind' },
        revision: 4,
        migrationSource: null,
      },
      [],
    );
    await copyHooks(useCase());
    expect((await hooks.listForOwner('agent', targetId))[0]).toMatchObject({
      event: 'context_compression_before',
      resolution: 'override',
      enabled: false,
      order: 9,
      condition: { op: 'exists', path: 'trigger.kind' },
    });
  });

  it('preserves Action order and failure policy while regenerating IDs', async () => {
    const firstId = randomUUID();
    const secondId = randomUUID();
    await createHook('agent', sourceId, [
      action(
        {
          id: firstId,
          kind: 'transform',
          enabled: true,
          order: 0,
          condition: null,
          transform: { type: 'transform', id: 'memory-extraction' },
          config: { scope: 'project' },
        },
        0,
        {
          kind: 'fallback',
          actionId: secondId,
        },
      ),
      action(
        {
          id: secondId,
          kind: 'transform',
          enabled: true,
          order: 1,
          condition: null,
          transform: { type: 'transform', id: 'memory-extraction' },
          config: { scope: 'user' },
        },
        1,
      ),
    ]);
    await copyHooks(useCase());
    const copied = (await hooks.listForOwner('agent', targetId))[0]!.actions;
    expect(copied.map((item) => item.order)).toEqual([0, 1]);
    expect((copied[0]!.failurePolicy as any).actionId).toBe(copied[1]!.id);
    expect(copied.map((item) => item.id)).not.toContain(firstId);
  });

  it('leaves no source Agent, Hook, or Action IDs in the copied graph', async () => {
    const actionId = randomUUID();
    const definition = await createHook('agent', sourceId, [
      action({
        id: actionId,
        kind: 'transform',
        enabled: true,
        order: 0,
        condition: null,
        transform: { type: 'transform', id: 'memory-extraction' },
        config: { scope: 'project' },
      }),
    ]);
    await copyHooks(useCase());
    const serialized = JSON.stringify(await hooks.listForOwner('agent', targetId));
    expect(serialized).not.toContain(sourceId);
    expect(serialized).not.toContain(definition.id);
    expect(serialized).not.toContain(actionId);
  });
});

it('preserves configured default responses when copying an Agent to another project', async () => {
  const sourceId = randomUUID();
  const targetProjectId = randomUUID();
  const responses = [{ id: randomUUID(), label: 'Sem acesso', text: 'Não tenho acesso a esse recurso.' }];
  const source = {
    id: sourceId,
    name: 'Choice Agent',
    description: '',
    scopeProjectId: null,
    executionSequence: [],
    resolvedExecutionSequence: [],
    toolCallPermissions: [],
    defaultResponses: responses,
  } as never;
  let created: any;
  const copied = { id: randomUUID(), scopeProjectId: targetProjectId, defaultResponses: responses } as never;
  const useCase = new CopyAgentToProjectUseCase(
    { info() {} } as never,
    { findAgentById: async () => source, findByProjectId: async () => [] } as never,
    {
      execute: async (input: any) => {
        created = input;
        return copied;
      },
    } as never,
  );
  expect((await useCase.execute(sourceId as never, targetProjectId as never)).defaultResponses).toEqual(responses);
  expect(created.defaultResponses).toEqual(responses);
});

it('keeps legacy choice engines unavailable and excludes source-project tools when copying an Agent (CSOL-24)', async () => {
  const sourceId = randomUUID();
  const targetProjectId = randomUUID();
  const graph = emptyDecisionGraphFallback();
  graph.nodes.push({ id: 'remember', kind: 'tool', toolId: 'memory_write', argumentSource: 'fixed', arguments: {} });
  const model = { id: 'model-1', name: 'Jev', interactionKind: 'choice', outputModalities: ['decision:choice'] };
  const source = {
    id: sourceId,
    name: 'Memory Agent',
    description: '',
    scopeProjectId: randomUUID(),
    decisionGraph: graph,
    executionSequence: [{ type: 'model', id: model.id }],
    resolvedExecutionSequence: [{ type: 'model', id: model.id, entity: model }],
    toolCallPermissions: [{ kind: 'tool', toolId: randomUUID(), tool: { name: 'memory_write', projectId: randomUUID() } }],
    defaultResponses: [],
  } as never;
  let created: any;
  const useCase = new CopyAgentToProjectUseCase(
    { info() {} } as never,
    { findAgentById: async () => source, findByProjectId: async () => [] } as never,
    {
      execute: async (input: any) => {
        created = input;
        return { ...input, id: randomUUID(), resolvedExecutionSequence: source.resolvedExecutionSequence };
      },
    } as never,
  );
  const copied = await useCase.execute(sourceId as never, targetProjectId as never);
  // System 1 graph execution and its copy fields were removed together. A legacy
  // source must not reintroduce that topology or gain its source project's tools.
  expect(created).not.toHaveProperty('decisionGraph');
  expect(created).not.toHaveProperty('actionSurface');
  expect(copied).not.toHaveProperty('decisionGraph');
  expect(created.toolCallPermissions).toEqual([]);
  expect(copied.copyReport?.omittedProjectPermissionCount).toBe(1);
  expect(created.executionSequence).toEqual(source.executionSequence);
  expect(source.decisionGraph).toBe(graph);
  expect(graph.nodes.some((node) => node.id === 'remember')).toBe(true);
  const inspection = await new AgentRuntimeInspector().inspect({ projectId: targetProjectId, agent: copied });
  expect(inspection).not.toHaveProperty('decisionGraph');
  expect(inspection.operations[0]).toMatchObject({
    status: 'unavailable',
    contractStatus: 'unavailable',
    contractReason: 'system_one_engine_removed',
    capabilityScope: { allowed: [] },
  });
  expect(inspection.compatibilityDiagnostics).toContainEqual({
    code: 'system_one_removed',
    message: 'Choice/System 1 engines were removed; replace them with a generative model in the execution sequence.',
  });
});

it('preserves supported generative configuration while omitting unbound source-project tools', async () => {
  const sourceId = randomUUID();
  const targetProjectId = randomUUID();
  const portableToolId = randomUUID();
  const sourceProjectToolId = randomUUID();
  const model = { id: randomUUID(), name: 'Generative', supportsStreaming: true, supportsTools: true };
  const sequence = [{ type: 'model', id: model.id }];
  const defaultResponses = [{ id: 'need-access', label: 'Need access', text: 'Grant access first.' }];
  const source = {
    id: sourceId,
    name: 'Generative Agent',
    description: '',
    scopeProjectId: randomUUID(),
    executionSequence: sequence,
    resolvedExecutionSequence: [{ type: 'model', id: model.id, entity: model }],
    defaultResponses,
    generativeUiEnabled: false,
    toolCallPermissions: [
      { kind: 'tool', toolId: portableToolId, tool: { name: 'builtin_read', projectId: null } },
      { kind: 'tool', toolId: sourceProjectToolId, tool: { name: 'private_source_tool', projectId: randomUUID() } },
    ],
  } as never;
  let created: any;
  const useCase = new CopyAgentToProjectUseCase(
    { info() {} } as never,
    { findAgentById: async () => source, findByProjectId: async () => [] } as never,
    {
      execute: async (input: any) => {
        created = input;
        return { ...input, id: randomUUID(), resolvedExecutionSequence: source.resolvedExecutionSequence };
      },
    } as never,
  );
  const copied = await useCase.execute(sourceId as never, targetProjectId as never);
  expect(created.executionSequence).toEqual(sequence);
  expect(created.defaultResponses).toEqual(defaultResponses);
  expect(created.generativeUiEnabled).toBe(false);
  expect(created.scopeProjectId).toBe(targetProjectId);
  expect(created.toolCallPermissions.map((permission: any) => permission.toolId)).toEqual([portableToolId]);
  expect(copied.copyReport).toMatchObject({ copiedPermissionCount: 1, omittedProjectPermissionCount: 1 });
  const inspection = await new AgentRuntimeInspector().inspect({ projectId: targetProjectId, agent: copied });
  expect(inspection.operations[0]).toMatchObject({ status: 'compatible', contractStatus: 'not_applicable', engine: { ref: model.id } });
  expect(inspection.compatibilityDiagnostics).toEqual([]);
});
