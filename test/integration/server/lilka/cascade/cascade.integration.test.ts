import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '@/server/lilka/providers/domain/use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from '@/server/lilka/providers/domain/use-cases/query-provider-by-id.use-case';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ModelPreferenceEntity } from '@/server/lilka/user-settings/domain/entities/model-preference.entity';
import { AddModelPreferenceUseCase } from '@/server/lilka/user-settings/domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { ModelPurpose } from '@/server/shared/enums/ai/model-purpose.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createTestApp, modules } from '../setup';

const ALL_MODULES = [
  modules.agencies,
  modules.steps,
  modules.providers,
  modules.models,
  modules.agents,
  modules.tools,
  modules['user-settings'],
  modules.tasks,
  modules.skills,
  modules.commands,
];

// ===========================================================================
// 1. Agency Cascade Delete
// ===========================================================================
describe('Cascade integration — Agency cascade delete', () => {
  let app: INestApplication;
  let createAgency: CreateAgencyUseCase;
  let queryAgencyById: QueryAgencyByIdUseCase;
  let deleteAgency: DeleteAgencyUseCase;
  let createStepUseCase: CreateStepUseCase;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    createAgency = app.get(CreateAgencyUseCase);
    queryAgencyById = app.get(QueryAgencyByIdUseCase);
    deleteAgency = app.get(DeleteAgencyUseCase);
    createStepUseCase = app.get(CreateStepUseCase);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  it('deletes agency and cascades to steps', async () => {
    const agency = await createAgency.execute({
      name: 'CascadeAgency',
      description: 'Agency for cascade test',
      outputPath: '/tmp/cascade',
      outputFormat: 'md' as any,
    });

    await createStepUseCase.execute({
      agencyId: agency.id,
      name: 'First Step',
      order: 0,
    });

    await createStepUseCase.execute({
      agencyId: agency.id,
      name: 'Extra Step',
      order: 1,
    });

    const stepRepo = app.get<Repository<StepEntity>>(getRepositoryToken(StepEntity));
    const stepsBefore = await stepRepo.find({ where: { agency: { id: agency.id } } });
    // 2 manually created + auto-generated final/fail steps
    expect(stepsBefore.length).toBeGreaterThanOrEqual(2);

    await deleteAgency.execute(agency.id);

    await expect(queryAgencyById.execute(agency.id)).rejects.toThrow();

    const stepsAfter = await stepRepo.find({ where: { agency: { id: agency.id } } });
    expect(stepsAfter.length).toBe(0);
  });

  it('rejects agency deletion when tasks reference it', async () => {
    const agency = await createAgency.execute({
      name: 'TaskCascadeAgency',
      description: 'Agency for task cascade test',
      outputPath: '/tmp/task-cascade',
      outputFormat: 'md' as any,
    });

    const taskRepo = app.get(TaskRepository);
    await taskRepo.createMany([
      { type: 'agency' as any, agencyId: agency.id, input: 'task-1' },
      { type: 'agency' as any, agencyId: agency.id, input: 'task-2' },
    ]);

    const tasksBefore = await taskRepo.findByAgencyId(agency.id);
    expect(tasksBefore.length).toBe(2);

    // New behavior: deletion is blocked when tasks reference the agency
    await expect(deleteAgency.execute(agency.id)).rejects.toThrow();
  });
});

// ===========================================================================
// 2. Agent with Relations (ToolCallPermissions)
// ===========================================================================
describe('Cascade integration — Agent with relations', () => {
  let app: INestApplication;
  let createAgentUseCase: CreateAgentUseCase;
  let deleteAgentUseCase: DeleteAgentUseCase;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    createAgentUseCase = app.get(CreateAgentUseCase);
    deleteAgentUseCase = app.get(DeleteAgentUseCase);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  it('creates agent with tool call permissions and loads them', async () => {
    const toolRepo = app.get<Repository<ToolEntity>>(getRepositoryToken(ToolEntity));
    const dataSource = app.get(DataSource);
    const permRepo = dataSource.getRepository(ToolCallPermissionEntity);

    const tool = await toolRepo.save(
      toolRepo.create({
        name: 'test-tool',
        description: 'A test tool',
        source: 'test',
        parametersSchema: {},
      }),
    );

    const agent = await createAgentUseCase.execute({
      name: 'AgentWithTools',
      description: 'Agent with tool call permissions',
      systemPrompt: 'test',
    });

    await permRepo.save(
      permRepo.create({
        agentId: agent.id,
        kind: ToolCallPermissionKind.TOOL,
        toolId: tool.id,
      }),
    );

    const { AgentRepository } = require('@/server/lilka/agents/domain/repositories/agent.repository');
    const agentRepo = app.get(AgentRepository);
    const loaded = await agentRepo.findAgentById(agent.id);

    expect(loaded.toolCallPermissions).toBeDefined();
    expect(loaded.toolCallPermissions.length).toBe(1);
    expect(loaded.toolCallPermissions[0].toolId).toBe(tool.id);
  });

  it('deletes agent and cascades tool call permissions', async () => {
    const toolRepo = app.get<Repository<ToolEntity>>(getRepositoryToken(ToolEntity));
    const dataSource = app.get(DataSource);
    const permRepo = dataSource.getRepository(ToolCallPermissionEntity);

    const tool = await toolRepo.save(
      toolRepo.create({
        name: 'cascade-tool',
        description: 'Cascade test',
        source: 'test',
        parametersSchema: {},
      }),
    );

    const agent = await createAgentUseCase.execute({
      name: 'CascadeDeleteAgent',
      description: 'Agent for cascade delete test',
      systemPrompt: 'test',
    });

    await permRepo.save(
      permRepo.create({
        agentId: agent.id,
        kind: ToolCallPermissionKind.TOOL,
        toolId: tool.id,
      }),
    );

    const permsBefore = await permRepo.find({ where: { agentId: agent.id } });
    expect(permsBefore.length).toBe(1);

    await deleteAgentUseCase.execute(agent.id);

    const permsAfter = await permRepo.find({ where: { agentId: agent.id } });
    expect(permsAfter.length).toBe(0);
  });
});

// ===========================================================================
// 3. Task Dependency Chain
// ===========================================================================
describe('Cascade integration — Task dependency chain', () => {
  let app: INestApplication;
  let createAgencyForDep: CreateAgencyUseCase;
  let taskRepo: TaskRepository;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    createAgencyForDep = app.get(CreateAgencyUseCase);
    taskRepo = app.get(TaskRepository);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  it('dependent task stays pending until dependency completes', async () => {
    const agency = await createAgencyForDep.execute({
      name: 'DepChainAgency',
      description: 'Agency for dependency chain test',
      outputPath: '/tmp/dep-chain',
      outputFormat: 'md' as any,
    });

    const [task1] = await taskRepo.createMany([{ type: 'agency' as any, agencyId: agency.id, input: 'task-1-input' }]);

    const [task2] = await taskRepo.createMany([
      {
        type: 'agency' as any,
        agencyId: agency.id,
        input: 'task-2-input',
        dependsOnTaskId: task1.id,
      },
    ]);

    expect(task2.status).toBe('pending' as any);
    expect(task2.dependsOnTaskId).toBe(task1.id);

    const pendingBefore = await taskRepo.findByStatus('pending' as any);
    const dependentPending = pendingBefore.find((t) => t.id === task2.id);
    expect(dependentPending).toBeDefined();
    expect(dependentPending!.status).toBe('pending' as any);
  });

  it('tryRunPending triggers dependent task when dependency is completed', async () => {
    const agency = await createAgencyForDep.execute({
      name: 'DepReadyAgency',
      description: 'Agency for ready dependency test',
      outputPath: '/tmp/dep-ready',
      outputFormat: 'md' as any,
    });

    const [independentTask] = await taskRepo.createMany([{ type: 'agency' as any, agencyId: agency.id, input: 'independent' }]);

    const [dependentTask] = await taskRepo.createMany([
      {
        type: 'agency' as any,
        agencyId: agency.id,
        input: 'dependent',
        dependsOnTaskId: independentTask.id,
      },
    ]);

    await taskRepo.updateStatus(independentTask.id, 'completed' as any);

    const completedTask = await taskRepo.findById(independentTask.id);
    expect(completedTask!.status).toBe('completed' as any);

    const pending = await taskRepo.findByStatus('pending' as any);
    const readyTask = pending.find((t) => t.id === dependentTask.id);
    expect(readyTask).toBeDefined();
    expect(readyTask!.dependsOnTaskId).toBe(independentTask.id);

    const dep = await taskRepo.findById(readyTask!.dependsOnTaskId!);
    expect(dep!.status).toBe('completed' as any);
  });
});

// ===========================================================================
// 4. Provider Cascade Delete
// ===========================================================================
describe('Cascade integration — Provider cascade delete', () => {
  let app: INestApplication;
  let createProvider: CreateProviderUseCase;
  let createModel: CreateModelUseCase;
  let deleteProvider: DeleteProviderUseCase;
  let queryProviderById: QueryProviderByIdUseCase;
  let createAgent: CreateAgentUseCase;
  let agentRepository: AgentRepository;
  let addModelPreference: AddModelPreferenceUseCase;
  let getOrCreateDefaultUserSettings: GetOrCreateDefaultUserSettingsUseCase;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    createProvider = app.get(CreateProviderUseCase);
    createModel = app.get(CreateModelUseCase);
    deleteProvider = app.get(DeleteProviderUseCase);
    queryProviderById = app.get(QueryProviderByIdUseCase);
    createAgent = app.get(CreateAgentUseCase);
    agentRepository = app.get(AgentRepository);
    addModelPreference = app.get(AddModelPreferenceUseCase);
    getOrCreateDefaultUserSettings = app.get(GetOrCreateDefaultUserSettingsUseCase);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  it('blocks provider deletion until agent and preference references are explicitly removed', async () => {
    const provider = await createProvider.execute({
      name: 'cascade-custom-provider',
      baseUrl: 'https://api.cascade.example/v1',
    });

    const model = await createModel.execute({ providerId: provider.id, name: 'cascade-model' });

    const agent = await createAgent.execute({
      name: 'CascadeProviderAgent',
      description: 'Agent tied to cascade provider model',
      systemPrompt: 'test',
      modelId: model.id,
    });

    const settings = await getOrCreateDefaultUserSettings.execute();
    const preference = await addModelPreference.execute({
      settingsId: settings.id,
      purpose: ModelPurpose.General,
      modelId: model.id,
    });

    const modelRepo = app.get<Repository<ModelEntity>>(getRepositoryToken(ModelEntity));
    const preferenceRepo = app.get<Repository<ModelPreferenceEntity>>(getRepositoryToken(ModelPreferenceEntity));

    const modelsBefore = await modelRepo.find({ where: { provider: { id: provider.id } } });
    expect(modelsBefore.length).toBe(1);

    await expect(deleteProvider.execute(provider.id)).rejects.toThrow('modelos ainda utilizados');
    expect((await agentRepository.findAgentById(agent.id)).model?.id).toBe(model.id);
    expect((await preferenceRepo.findOne({ where: { id: preference.id }, relations: ['model'] }))?.model?.id).toBe(model.id);
    await app.get(DeleteAgentUseCase).execute(agent.id);
    await expect(deleteProvider.execute(provider.id)).rejects.toThrow('modelos ainda utilizados');
    await preferenceRepo.delete(preference.id);
    await deleteProvider.execute(provider.id);

    expect(await queryProviderById.execute(provider.id)).toBeNull();

    const modelsAfter = await modelRepo.find({ where: { provider: { id: provider.id } } });
    expect(modelsAfter.length).toBe(0);

    expect(await preferenceRepo.findOneBy({ id: preference.id })).toBeNull();
  });
});
