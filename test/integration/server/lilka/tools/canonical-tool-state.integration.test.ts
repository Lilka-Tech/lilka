import 'reflect-metadata';
import { afterAll, beforeAll, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { AgencyRepositoryAdapter } from '@/server/lilka/agencies/outbound/adapters/agency.repository.adapter';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ParallelStepTopologyService } from '@/server/lilka/steps/domain/services/parallel-step-topology.service';
import { QueryStepByIdUseCase } from '@/server/lilka/steps/domain/use-cases/query-step-by-id.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { StepReferenceValidator } from '@/server/lilka/steps/domain/validators/step-reference.validator';
import { StepRepositoryAdapter } from '@/server/lilka/steps/outbound/adapters/step.repository.adapter';
import { DotAgentsAgentCapabilityService } from '@/server/lilka/tools/application/services/dotagents-agent-capability.service';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { DotAgentsTaskCapabilityService } from '@/server/lilka/tools/application/services/dotagents-task-capability.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const logger = { info() {}, debug() {}, error() {}, warn() {} } as any;
let db: DataSource;
beforeAll(async () => {
  db = await createLilkaSqliteDataSource().initialize();
}, 30000);
afterAll(async () => {
  if (db?.isInitialized) await db.destroy();
});
function discoveryFixture() {
  const map = new Map();
  const registry = {
    register: (name: string, definition: any) => map.set(name, definition),
    get: (name: string) => map.get(name),
    values: () => [...map.values()],
  } as any;
  return { registry, service: new ToolDiscoveryService(logger, registry, new WorkspaceToolDispatcher(logger, registry), {} as any) };
}
function seedSchema(slug: string) {
  const seed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === slug);
  if (!seed) throw new Error(`Missing DotAgents seed schema for ${slug}`);
  return seed.definition.parameters;
}
function agentRepository() {
  return new AgentRepositoryAdapter(
    db.getRepository(AgentEntity),
    db.getRepository(ToolCallPermissionEntity),
    db.getRepository(ModelEntity),
    db.getRepository(AcpProviderEntity),
    logger,
  );
}

it('persists legacy model patches into canonical resolution, preserves concurrent unrelated edits and exposes safe readback', async () => {
  const project = await db.getRepository(ProjectEntity).save({ name: 'Canonical project' });
  const provider = await db.getRepository(ProviderEntity).save({ name: 'Local test', baseUrl: 'http://unused.invalid', apiKey: 'never-return-test-secret' });
  const models = await db.getRepository(ModelEntity).save(
    ['A', 'B', 'Fallback'].map((name) => ({
      name,
      provider,
      pricePerMTokensIn: 0.5,
      pricePerMTokensOut: 1,
      pricePerMTokensCachedIn: 0,
      interactionKind: 'generative' as const,
    })),
  );
  const acp = await db.getRepository(AcpProviderEntity).save({ name: 'Fake ACP', command: 'never-executed' });
  const agent = await db.getRepository(AgentEntity).save({
    name: 'Canonical',
    description: 'original',
    scopeType: 'project' as any,
    scopeProjectId: project.id,
    model: models[0],
    executionSequence: [
      { type: 'acp', id: acp.id },
      { type: 'model', id: models[0].id },
      { type: 'model', id: models[2].id },
    ],
  });
  const repository = agentRepository();
  const update = new UpdateAgentUseCase(logger, repository, undefined, undefined, db);
  const { registry, service } = discoveryFixture();
  const agents = new DotAgentsAgentCapabilityService(
    registry,
    new QueryAgentsUseCase(logger, repository),
    new QueryAgentByIdUseCase(logger, repository),
    {} as any,
    {} as any,
    update,
    {} as any,
    new WorkspaceToolsMappers(),
  ).build() as {
    get: (projectId: string | null, id: string) => Promise<unknown>;
    update: (projectId: string | null, input: Record<string, unknown>) => Promise<unknown>;
  };
  registry.register('get_agent', {
    name: 'get_agent',
    group: 'harness-control',
    description: 'get_agent',
    parametersSchema: seedSchema('get_agent'),
    execute: (input: any, _signal: any, executionScope: any) => agents.get(executionScope?.projectId ?? null, String(input.id)),
  });
  registry.register('update_agent', {
    name: 'update_agent',
    group: 'harness-control',
    description: 'update_agent',
    parametersSchema: seedSchema('update_agent'),
    execute: (input: any, _signal: any, executionScope: any) => agents.update(executionScope?.projectId ?? null, input),
  });
  const scope = { executionScope: { projectId: project.id } };
  const result = (await service.execute('update_agent', { id: agent.id, modelId: models[1].id }, ['update_agent'], undefined, [], scope)) as any;
  expect(result.success).not.toBe(false);
  let read = (await service.execute('get_agent', { id: agent.id }, ['get_agent'], undefined, [], scope)) as any;
  expect(read.modelId).toBe(models[1].id);
  expect(read.executionSequence).toEqual([
    { type: 'model', id: models[1].id },
    { type: 'model', id: models[2].id },
  ]);
  const hydrated = await repository.findAgentById(agent.id);
  expect(hydrated.resolvedExecutionSequence?.map((entry) => entry.entity.id)).toEqual([models[1].id, models[2].id]);
  await Promise.all([update.execute(agent.id, { description: 'concurrent change' }), update.execute(agent.id, { fallbackModelIds: [] })]);
  read = (await service.execute('get_agent', { id: agent.id }, ['get_agent'], undefined, [], scope)) as any;
  expect(read.description).toBe('concurrent change');
  expect(read.executionSequence).toEqual([{ type: 'model', id: models[1].id }]);
  expect(JSON.stringify(read)).not.toContain('never-return-test-secret');
  const summary = new WorkspaceToolsMappers().mapModelSummary(models[0]);
  expect(summary).toMatchObject({ interactionKind: 'generative', pricePerMTokensIn: 0.5, pricePerMTokensOut: 1, pricePerMTokensCachedIn: 0 });
  const foreign = await db.getRepository(ProjectEntity).save({ name: 'Other project' });
  const denied = (await service.execute('update_agent', { id: agent.id, description: 'forged change' }, ['update_agent'], undefined, [], {
    executionScope: { projectId: foreign.id },
  })) as any;
  expect(denied.code).toBe('WORKSPACE_TOOL_PERMISSION_DENIED');
  expect((await repository.findAgentById(agent.id)).description).toBe('concurrent change');
  await service.execute(
    'update_agent',
    { id: agent.id, modelId: models[1].id, executionSequence: [{ type: 'model', id: models[0].id }] },
    ['update_agent'],
    undefined,
    [],
    scope,
  );
  expect((await repository.findAgentById(agent.id)).model?.id).toBe(models[0].id);
  await service.execute('update_agent', { id: agent.id, executionSequence: [] }, ['update_agent'], undefined, [], scope);
  expect((await repository.findAgentById(agent.id)).executionSequence).toEqual([]);
  expect((await repository.findAgentById(agent.id)).model).toBeNull();
  const mixed = await db.getRepository(AgentEntity).save({
    name: 'Interleaved',
    model: models[0],
    executionSequence: [
      { type: 'model', id: models[0].id },
      { type: 'acp', id: acp.id, registryId: 'fake-registry' },
      { type: 'model', id: models[2].id },
    ],
  });
  await update.execute(mixed.id, { modelId: models[1].id });
  expect((await repository.findAgentById(mixed.id)).executionSequence).toEqual([
    { type: 'model', id: models[1].id },
    { type: 'model', id: models[2].id },
  ]);
  await update.execute(mixed.id, { executionSequence: [{ type: 'acp', id: acp.id, registryId: 'fake-registry' }] });
  expect((await repository.findAgentById(mixed.id)).executionSequence).toEqual([{ type: 'acp', id: acp.id, registryId: 'fake-registry' }]);
  await expect(
    update.execute(mixed.id, {
      executionSequence: [
        { type: 'acp', id: acp.id, registryId: 'fake-registry' },
        { type: 'model', id: models[1].id },
      ],
    }),
  ).rejects.toThrow(/não suportam fallback/i);
  const legacy = await db.getRepository(AgentEntity).save({ name: 'Legacy', description: 'fixture', model: models[0], executionSequence: [] });
  await update.execute(legacy.id, { modelId: models[1].id });
  expect((await repository.findAgentById(legacy.id)).resolvedExecutionSequence?.[0]?.id).toBe(models[1].id);
  const create = new CreateAgentUseCase(logger, repository, { assertSelectable: async () => undefined } as any, undefined, undefined, undefined, db);
  const explicitAutomatic = await create.execute({ name: 'Automatic', modelId: models[1].id, executionSequence: [] } as any);
  expect(explicitAutomatic.executionSequence).toEqual([]);
  expect((await repository.findAgentById(explicitAutomatic.id)).model).toBeNull();
});

it('clears step relations and command template via discovery, persists null and blocks foreign project writes', async () => {
  const project = await db.getRepository(ProjectEntity).save({ name: 'Nullable project' });
  const agency = await db.getRepository(AgencyEntity).save({ name: 'Owned', description: 'fixture', projectId: project.id });
  const nested = await db.getRepository(AgencyEntity).save({ name: 'Nested', description: 'fixture', projectId: project.id });
  const agent = await db
    .getRepository(AgentEntity)
    .save({ name: 'Nullable worker', description: 'fixture', scopeType: 'project' as any, scopeProjectId: project.id });
  const parent = await db.getRepository(StepEntity).save({ name: 'Parent', agencyId: agency.id });
  const step = await db.getRepository(StepEntity).save({ name: 'Child', agencyId: agency.id, agentId: agent.id, subAgencyId: nested.id, parentId: parent.id });
  const steps = new StepRepositoryAdapter(logger, db.getRepository(StepEntity), db);
  const agencies = new AgencyRepositoryAdapter(db.getRepository(AgencyEntity), logger);
  const validator = new StepReferenceValidator(logger, steps, agencies, agentRepository());
  const { registry, service } = discoveryFixture();
  const commands = new CommandRepository(db.getRepository(CommandEntity), db.getRepository(ProjectEntity), logger);
  const capabilities = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
    queryStep: new QueryStepByIdUseCase(logger, steps),
    updateStep: new UpdateStepUseCase(logger, steps, validator, new ParallelStepTopologyService(steps), db),
    queryAgency: new QueryAgencyByIdUseCase(logger, agencies),
    workspaceMappers: new WorkspaceToolsMappers(),
    queryCommand: new QueryCommandByIdUseCase(logger, commands),
    updateCommand: new UpdateCommandUseCase(logger, commands),
  }) as DotAgentsCapabilityService;
  const stepCap = capabilities.build(['steps']).steps as {
    execute: (name: string, input: Record<string, unknown>, projectId: string | null) => Promise<unknown>;
  };
  const commandCap = capabilities.build(['commands']).commands as {
    get: (projectId: string, id: string) => Promise<unknown>;
    update: (projectId: string, id: string, patch: Record<string, unknown>) => Promise<unknown>;
  };
  registry.register('update_station', {
    name: 'update_station',
    group: 'harness-control',
    description: 'update_station',
    parametersSchema: seedSchema('update_station'),
    execute: (input: any, _signal: any, executionScope: any) => stepCap.execute('update_station', input, executionScope?.projectId ?? null),
  });
  const scope = { executionScope: { projectId: project.id } };
  const result = (await service.execute(
    'update_station',
    { id: step.id, agentId: null, subLineId: null, parentId: null },
    ['update_station'],
    undefined,
    [],
    scope,
  )) as any;
  expect(result.success).not.toBe(false);
  const cleared = await db.getRepository(StepEntity).findOneByOrFail({ id: step.id });
  expect([cleared.agentId, cleared.subAgencyId, cleared.parentId]).toEqual([null, null, null]);
  const foreign = await db.getRepository(ProjectEntity).save({ name: 'Foreign' });
  const denied = (await service.execute('update_station', { id: step.id, name: 'crossed' }, ['update_station'], undefined, [], {
    executionScope: { projectId: foreign.id },
  })) as any;
  expect(denied.code).toBe('WORKSPACE_TOOL_PERMISSION_DENIED');
  expect((await steps.findById(step.id))?.name).toBe('Child');
  const foreignAgent = await db
    .getRepository(AgentEntity)
    .save({ name: 'Foreign worker', description: 'fixture', scopeType: 'project' as any, scopeProjectId: foreign.id });
  const foreignBinding = (await service.execute('update_station', { id: step.id, agentId: foreignAgent.id }, ['update_station'], undefined, [], scope)) as any;
  expect(foreignBinding.success).toBe(false);
  expect((await steps.findById(step.id))?.agentId).toBeNull();

  const command = await db
    .getRepository(CommandEntity)
    .save({ name: 'Clear template', description: 'fallback', projectId: project.id, inputTemplate: 'Original {{input}}' });
  registry.register('update_command', {
    name: 'update_command',
    group: 'harness-control',
    description: 'update_command',
    parametersSchema: seedSchema('update_command'),
    execute: (input: any, _signal: any, executionScope: any) => commandCap.update(executionScope?.projectId, String(input.id), input),
  });
  registry.register('get_command', {
    name: 'get_command',
    group: 'harness-control',
    description: 'get_command',
    parametersSchema: seedSchema('get_command'),
    execute: (input: any, _signal: any, executionScope: any) => commandCap.get(executionScope?.projectId, String(input.id)),
  });
  await service.execute('update_command', { id: command.id, inputTemplate: null }, ['update_command'], undefined, [], scope);
  const reread = (await service.execute('get_command', { id: command.id }, ['get_command'], undefined, [], scope)) as any;
  expect(reread.inputTemplate).toBeNull();
});

it('persists normal chat context through builder, discovery, dispatcher and auto-starts the task', async () => {
  const { TaskEntity } = await import('@/server/lilka/tasks/domain/entities/task.entity');
  const { TaskRepositoryAdapter } = await import('@/server/lilka/tasks/outbound/adapters/task.repository.adapter');
  const { CreateTaskUseCase } = await import('@/server/lilka/tasks/domain/use-cases/create-task.use-case');
  const { ToolSetBuilderAdapter } = await import('@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter');
  const { ToolSetBuilderService } = await import('@/server/lilka/messages/domain/services/tool-set-builder.service');
  const { DiscoveryToolSetBuilder } = await import('@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder');
  const project = await db.getRepository(ProjectEntity).save({ name: 'Chat task context', localFolderPath: '/tmp/lilka-contract-test-never-accessed' });
  const agent = await db
    .getRepository(AgentEntity)
    .save({ name: 'Chat task worker', description: 'fixture', scopeType: 'project' as any, scopeProjectId: project.id });
  const repository = new TaskRepositoryAdapter(logger, db.getRepository(TaskEntity));
  let executions = 0;
  const create = new CreateTaskUseCase(
    repository,
    {
      execute: async () => {
        executions++;
      },
    } as any,
    {} as any,
    {} as any,
    logger,
    db.getRepository(ProjectEntity),
    { currentSelection: async () => null } as any,
    {} as any,
    {} as any,
  );
  const { registry, service } = discoveryFixture();
  const tasks = new DotAgentsTaskCapabilityService(repository, create, new WorkspaceToolsMappers());
  registry.register('create_task', {
    name: 'create_task',
    group: 'workspace',
    description: 'create_task',
    parametersSchema: seedSchema('create_task'),
    execute: (input: any, _signal: any, executionScope: any) =>
      (tasks.build(executionScope) as { create: (payload: Record<string, unknown>, callScope: Record<string, unknown>) => Promise<unknown> }).create(input, {
        projectId: executionScope?.projectId ?? null,
        agentId: executionScope?.agentId ?? null,
        conversationId: executionScope?.conversationId ?? null,
        taskId: executionScope?.taskId ?? null,
      }),
  });
  const adapter = new ToolSetBuilderAdapter(logger, new ToolSetBuilderService(logger), new DiscoveryToolSetBuilder(logger, service, {} as any), {} as any);
  const conversationId = '10000000-0000-4000-8000-000000000050';
  const tools = await adapter.buildToolSet(
    [{ kind: 'tool', tool: { name: 'create_task', kind: 'builtin' } }] as any,
    { projectId: project.id, agentId: agent.id, conversationId } as any,
  );
  const created = await (tools.execute_tools as any).execute({
    name: 'create_task',
    args: {
      type: 'agent',
      title: '  Auto-started agent task  ',
      input: 'Auto-start this task',
      wait: false,
      __activeProjectId: 'forged',
      __activeAgentId: 'forged',
      __activeConversationId: 'forged',
    },
  });
  const stored = await db.getRepository(TaskEntity).findOneByOrFail({ id: created.id });
  expect(stored.title).toBe('Auto-started agent task');
  expect(stored.projectId).toBe(project.id);
  expect(stored.agentId).toBe(agent.id);
  expect(stored.context?.currentPath).toBe(project.localFolderPath);
  expect(stored.context?.originConversationId).toBe(conversationId);
  expect(stored.context?.originAgentId).toBe(agent.id);
  expect(stored.status).toBe('pending');
  expect(executions).toBe(1);
  const childTools = await adapter.buildToolSet(
    [{ kind: 'tool', tool: { name: 'create_task', kind: 'builtin' } }] as any,
    { projectId: project.id, agentId: agent.id, conversationId, taskContext: { taskId: stored.id } } as any,
  );
  const child = await (childTools.execute_tools as any).execute({
    name: 'create_task',
    args: { type: 'agent', spawnedByTaskId: 'forged-parent', input: 'Auto-start this child task', wait: false },
  });
  const storedChild = await db.getRepository(TaskEntity).findOneByOrFail({ id: child.id });
  expect(storedChild.spawnedByTaskId).toBe(stored.id);
  expect(storedChild.projectId).toBe(project.id);
  expect(storedChild.context?.originConversationId).toBe(conversationId);
  expect(storedChild.context?.originAgentId).toBe(agent.id);
  expect(executions).toBe(2);
});
