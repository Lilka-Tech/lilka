import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { CommandService } from '@/server/lilka/commands/domain/services/command.service';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '@/server/lilka/models/domain/use-cases/delete-model.use-case';
import { QueryModelByIdUseCase } from '@/server/lilka/models/domain/use-cases/query-model-by-id.use-case';
import { QueryModelsByProviderUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { UpdateModelUseCase } from '@/server/lilka/models/domain/use-cases/update-model.use-case';
import { ProviderService } from '@/server/lilka/providers/domain/services/provider.service';
import { CreateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill-file.use-case';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill-file.use-case';
import { DeleteSkillUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { QuerySkillFilesUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-files.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { UpdateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill-file.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '@/server/lilka/steps/domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '@/server/lilka/steps/domain/use-cases/query-step-by-id.use-case';
import { QueryStepsByAgencyUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps-by-agency.use-case';
import { QueryStepsUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from '@/server/lilka/triggers/domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-user-settings-by-id.use-case';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
import { createE2EApp, e2eModules } from './setup';

@Injectable()
class _NoOpBootstrap {
  async onApplicationBootstrap() {}
}

let app: any;
let agentService: {
  createAgent: (data: any) => Promise<any>;
  queryAgents: () => Promise<any[]>;
  queryAgentById: (id: string) => Promise<any>;
  updateAgent: (data: any) => Promise<any>;
  deleteAgent: (id: string) => Promise<void>;
};
let agencyService: {
  createAgency: (data: any) => Promise<any>;
  queryAgencies: () => Promise<any[]>;
  queryAgencyById: (id: string) => Promise<any>;
  updateAgency: (data: any) => Promise<any>;
  deleteAgency: (id: string) => Promise<void>;
};
let commandService: CommandService;
let skillService: {
  create: (data: any) => Promise<any>;
  findAll: () => Promise<any[]>;
  findById: (id: string) => Promise<any>;
  findByName: (name: string) => Promise<any>;
  update: (data: any) => Promise<any>;
  delete: (id: string) => Promise<any>;
  createFile: (data: any) => Promise<any>;
  findFilesBySkillId: (skillId: string) => Promise<any[]>;
  updateFile: (data: any) => Promise<any>;
  deleteFile: (fileId: string) => Promise<any>;
};
let triggerService: {
  createTrigger: (data: any) => Promise<any>;
  queryTriggers: () => Promise<any[]>;
  queryTriggerById: (id: string) => Promise<any>;
  updateTrigger: (data: any) => Promise<any>;
  deleteTrigger: (id: string) => Promise<any>;
};
let getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase;
let getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase;
let updateUserSettingsUseCase: UpdateUserSettingsUseCase;
let providerService: ProviderService;
let modelService: {
  createModel: (data: any) => Promise<any>;
  queryModels: () => Promise<any[]>;
  queryModelById: (id: string) => Promise<any>;
  queryModelsByProvider: (providerId: string) => Promise<any[]>;
  updateModel: (id: string, data: any) => Promise<any>;
  deleteModel: (id: string) => Promise<void>;
};
let stepService: {
  createStep: (data: any) => Promise<any>;
  querySteps: (options?: { limit?: number; offset?: number }) => Promise<{ data: any[]; total: number }>;
  queryStepById: (id: string) => Promise<any>;
  queryStepsByAgency: (agencyId: string) => Promise<any[]>;
  updateStep: (data: any) => Promise<any>;
  deleteStep: (id: string) => Promise<void>;
};
let taskRepo: TaskRepository;
let settingsRepo: Repository<UserSettingsEntity>;

const ALL_MODULES = [
  e2eModules.agents,
  e2eModules.agencies,
  e2eModules.commands,
  e2eModules.skills,
  e2eModules.triggers,
  e2eModules['user-settings'],
  e2eModules.providers,
  e2eModules.models,
  e2eModules.steps,
  e2eModules.tasks,
  e2eModules.tools,
];

beforeAll(async () => {
  ({ app } = await createE2EApp(ALL_MODULES));
  const createAgent = app.get(CreateAgentUseCase);
  const queryAgents = app.get(QueryAgentsUseCase);
  const queryAgentById = app.get(QueryAgentByIdUseCase);
  const updateAgent = app.get(UpdateAgentUseCase);
  const deleteAgent = app.get(DeleteAgentUseCase);
  agentService = {
    createAgent: (data: any) => createAgent.execute(data),
    queryAgents: () => queryAgents.execute(),
    queryAgentById: (id: string) => queryAgentById.execute(id),
    updateAgent: (data: any) => updateAgent.execute(data),
    deleteAgent: (id: string) => deleteAgent.execute(id),
  };
  const createAgencyUC = app.get(CreateAgencyUseCase);
  const queryAgenciesUC = app.get(QueryAgenciesUseCase);
  const queryAgencyByIdUC = app.get(
    require('@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case')
      .QueryAgencyByIdUseCase,
  );
  const updateAgencyUC = app.get(
    require('@/server/lilka/agencies/domain/use-cases/update-agency.use-case').UpdateAgencyUseCase,
  );
  const deleteAgencyUC = app.get(
    require('@/server/lilka/agencies/domain/use-cases/delete-agency.use-case').DeleteAgencyUseCase,
  );
  agencyService = {
    createAgency: (data: any) => createAgencyUC.execute(data),
    queryAgencies: () => queryAgenciesUC.execute(),
    queryAgencyById: (id: string) => queryAgencyByIdUC.execute(id),
    updateAgency: (data: any) => updateAgencyUC.execute(data),
    deleteAgency: (id: string) => deleteAgencyUC.execute(id),
  };
  commandService = app.get(CommandService);
  const createSkillUC = app.get(CreateSkillUseCase);
  const querySkillsUC = app.get(QuerySkillsUseCase);
  const querySkillByIdUC = app.get(QuerySkillByIdUseCase);
  const querySkillByNameUC = app.get(QuerySkillByNameUseCase);
  const updateSkillUC = app.get(UpdateSkillUseCase);
  const deleteSkillUC = app.get(DeleteSkillUseCase);
  const createSkillFileUC = app.get(CreateSkillFileUseCase);
  const querySkillFilesUC = app.get(QuerySkillFilesUseCase);
  const updateSkillFileUC = app.get(UpdateSkillFileUseCase);
  const deleteSkillFileUC = app.get(DeleteSkillFileUseCase);
  skillService = {
    create: (data: any) => createSkillUC.execute(data),
    findAll: () => querySkillsUC.execute(),
    findById: (id: string) => querySkillByIdUC.execute(id),
    findByName: (name: string) => querySkillByNameUC.execute(name),
    update: (data: any) => updateSkillUC.execute(data),
    delete: (id: string) => deleteSkillUC.execute(id),
    createFile: (data: any) => createSkillFileUC.execute(data),
    findFilesBySkillId: (skillId: string) => querySkillFilesUC.execute(skillId),
    updateFile: (data: any) => updateSkillFileUC.execute(data),
    deleteFile: (fileId: string) => deleteSkillFileUC.execute(fileId),
  };
  const createTriggerUC = app.get(CreateTriggerUseCase);
  const queryTriggersUC = app.get(QueryTriggersUseCase);
  const queryTriggerByIdUC = app.get(QueryTriggerByIdUseCase);
  const updateTriggerUC = app.get(UpdateTriggerUseCase);
  const deleteTriggerUC = app.get(DeleteTriggerUseCase);
  triggerService = {
    createTrigger: (data: any) => createTriggerUC.execute(data),
    queryTriggers: () => queryTriggersUC.execute(),
    queryTriggerById: (id: string) => queryTriggerByIdUC.execute(id),
    updateTrigger: (data: any) => updateTriggerUC.execute(data),
    deleteTrigger: (id: string) => deleteTriggerUC.execute(id),
  };
  getOrCreateDefaultUserSettingsUseCase = app.get(GetOrCreateDefaultUserSettingsUseCase);
  getUserSettingsByIdUseCase = app.get(GetUserSettingsByIdUseCase);
  updateUserSettingsUseCase = app.get(UpdateUserSettingsUseCase);
  providerService = app.get(ProviderService);
  const createModelUC = app.get(CreateModelUseCase);
  const queryModelsUC = app.get(QueryModelsUseCase);
  const queryModelByIdUC = app.get(QueryModelByIdUseCase);
  const queryModelsByProviderUC = app.get(QueryModelsByProviderUseCase);
  const updateModelUC = app.get(UpdateModelUseCase);
  const deleteModelUC = app.get(DeleteModelUseCase);
  modelService = {
    createModel: (data: any) => createModelUC.execute(data),
    queryModels: () => queryModelsUC.execute(),
    queryModelById: (id: string) => queryModelByIdUC.execute(id),
    queryModelsByProvider: (providerId: string) => queryModelsByProviderUC.execute(providerId),
    updateModel: (id: string, data: any) => updateModelUC.execute(id, data),
    deleteModel: (id: string) => deleteModelUC.execute(id),
  };
  const createStepUC = app.get(CreateStepUseCase);
  const queryStepsUC = app.get(QueryStepsUseCase);
  const queryStepByIdUC = app.get(QueryStepByIdUseCase);
  const queryStepsByAgencyUC = app.get(QueryStepsByAgencyUseCase);
  const updateStepUC = app.get(UpdateStepUseCase);
  const deleteStepUC = app.get(DeleteStepUseCase);
  stepService = {
    createStep: (data: any) => createStepUC.execute(data),
    querySteps: (options = {}) => queryStepsUC.execute(options),
    queryStepById: (id: string) => queryStepByIdUC.execute(id),
    queryStepsByAgency: (agencyId: string) => queryStepsByAgencyUC.execute(agencyId),
    updateStep: (data: any) => updateStepUC.execute(data),
    deleteStep: (id: string) => deleteStepUC.execute(id),
  };
  taskRepo = app.get(TaskRepository);
  settingsRepo = app.get('UserSettingsEntityRepository');
});

afterAll(async () => {
  await app.close();
});

// ---------------------------------------------------------------------------
// 1. Agent CRUD Workflow
// ---------------------------------------------------------------------------
describe('Agent CRUD Workflow', () => {
  let agentId: string;

  it('creates an agent with name, description, systemPrompt', async () => {
    const agent = await agentService.createAgent({
      name: 'Workflow Agent',
      description: 'Agent for full workflow test',
      systemPrompt: 'You are a test assistant',
    });
    expect(agent.id).toBeDefined();
    expect(agent.name).toBe('Workflow Agent');
    expect(agent.description).toBe('Agent for full workflow test');
    expect(agent.systemPrompt).toBe('You are a test assistant');
    agentId = agent.id;
  });

  it('queries all agents and finds the created one', async () => {
    const agents = await agentService.queryAgents();
    expect(agents.length).toBeGreaterThanOrEqual(1);
    const found = agents.find((a) => a.id === agentId);
    expect(found).toBeDefined();
    expect(found!.name).toBe('Workflow Agent');
  });

  it('queries agent by ID and verifies details', async () => {
    const agent = await agentService.queryAgentById(agentId);
    expect(agent).not.toBeNull();
    expect(agent!.id).toBe(agentId);
    expect(agent!.name).toBe('Workflow Agent');
    expect(agent!.systemPrompt).toBe('You are a test assistant');
  });

  it('updates agent name and systemPrompt', async () => {
    const updated = await agentService.updateAgent({
      id: agentId,
      name: 'Updated Workflow Agent',
      systemPrompt: 'Updated prompt',
    });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('Updated Workflow Agent');
    expect(updated!.systemPrompt).toBe('Updated prompt');
  });

  it('queries again and verifies updates persisted', async () => {
    const agent = await agentService.queryAgentById(agentId);
    expect(agent!.name).toBe('Updated Workflow Agent');
    expect(agent!.systemPrompt).toBe('Updated prompt');
  });

  it('deletes the agent', async () => {
    await agentService.deleteAgent(agentId);
  });

  it('verifies agent is gone after deletion', async () => {
    const agent = await agentService.queryAgentById(agentId);
    expect(agent).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 2. Agency CRUD Workflow
// ---------------------------------------------------------------------------
describe('Agency CRUD Workflow', () => {
  let agencyId: string;

  it('creates an agency with name, description, outputPath, outputFormat', async () => {
    const agency = await agencyService.createAgency({
      name: 'Workflow Agency',
      description: 'Agency for full workflow test',
      outputPath: '/tmp/workflow-test',
      outputFormat: 'md',
      enableDirectChat: false,
    });
    expect(agency.id).toBeDefined();
    expect(agency.name).toBe('Workflow Agency');
    expect(agency.description).toBe('Agency for full workflow test');
    expect(agency.outputPath).toBe('/tmp/workflow-test');
    expect(agency.outputFormat).toBe('md');
    agencyId = agency.id;
  });

  it('queries all agencies and finds the created one with auto-created entrypoint step', async () => {
    const agencies = await agencyService.queryAgencies();
    expect(agencies.length).toBeGreaterThanOrEqual(1);
    const found = agencies.find((a) => a.id === agencyId);
    expect(found).toBeDefined();
    expect(found!.steps).toBeDefined();
    expect(found!.steps.length).toBeGreaterThanOrEqual(1);
    const entrypoint = found!.steps.find((s: any) => s.name === 'Entrypoint');
    expect(entrypoint).toBeDefined();
    expect(entrypoint!.order).toBe(0);
  });

  it('queries agency by ID and verifies relations loaded', async () => {
    const agency = await agencyService.queryAgencyById(agencyId);
    expect(agency).not.toBeNull();
    expect(agency!.steps).toBeDefined();
    expect(agency!.steps.length).toBeGreaterThanOrEqual(1);
  });

  it('updates agency name', async () => {
    const updated = await agencyService.updateAgency({ id: agencyId, name: 'Updated Agency' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('Updated Agency');
  });

  it('deletes agency and verifies cascade deletes steps', async () => {
    // Grab step IDs before deletion
    const agency = await agencyService.queryAgencyById(agencyId);
    const stepIds = agency!.steps.map((s: any) => s.id);
    expect(stepIds.length).toBeGreaterThanOrEqual(1);

    await agencyService.deleteAgency(agencyId);

    const found = await agencyService.queryAgencyById(agencyId);
    expect(found).toBeNull();

    // Verify steps are also gone
    for (const stepId of stepIds) {
      const step = await stepService.queryStepById(stepId);
      expect(step).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Command CRUD Workflow
// ---------------------------------------------------------------------------
describe('Command CRUD Workflow', () => {
  let agentId: string;
  let commandId: string;

  beforeAll(async () => {
    const agent = await agentService.createAgent({
      name: 'CommandAgent',
      description: 'Agent for command tests',
      systemPrompt: 'test',
    });
    agentId = agent.id;
  });

  afterAll(async () => {
    await agentService.deleteAgent(agentId);
  });

  it('creates a command with name, description, agentId, inputTemplate', async () => {
    const command = await commandService.createCommand({
      name: 'Workflow Command',
      description: 'Command for workflow test',
      agentId,
      inputTemplate: 'Process: {{input}}',
    });
    expect(command.id).toBeDefined();
    expect(command.name).toBe('Workflow Command');
    expect(command.inputTemplate).toBe('Process: {{input}}');
    commandId = command.id;
  });

  it('queries all commands and finds the created one', async () => {
    const commands = await commandService.queryCommands();
    expect(commands.length).toBeGreaterThanOrEqual(1);
    const found = commands.find((c) => c.id === commandId);
    expect(found).toBeDefined();
  });

  it('queries command by ID', async () => {
    const command = await commandService.queryCommandById(commandId);
    expect(command).not.toBeNull();
    expect(command!.name).toBe('Workflow Command');
    expect(command!.agent).toBeDefined();
  });

  it('queries commands by agent', async () => {
    const commands = await commandService.queryCommandsByAgent(agentId);
    expect(commands.length).toBeGreaterThanOrEqual(1);
  });

  it('updates command name and description', async () => {
    const updated = await commandService.updateCommand({
      id: commandId,
      name: 'Updated Command',
      description: 'Updated description',
    });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('Updated Command');
  });

  it('deletes command and verifies it is gone', async () => {
    await commandService.deleteCommand(commandId);
    const found = await commandService.queryCommandById(commandId);
    expect(found).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 4. Skill CRUD Workflow
// ---------------------------------------------------------------------------
describe('Skill CRUD Workflow', () => {
  let skillId: string;

  it('creates a skill with name and description', async () => {
    const skill = await skillService.create({
      name: 'WorkflowSkill',
      description: 'Skill for workflow test',
    });
    expect(skill).not.toBeNull();
    expect(skill!.id).toBeDefined();
    skillId = skill!.id;
  });

  it('queries all skills and finds the created one', async () => {
    const skills = await skillService.findAll();
    expect(skills.length).toBeGreaterThanOrEqual(1);
    const found = skills.find((s) => s.id === skillId);
    expect(found).toBeDefined();
  });

  it('queries skill by ID', async () => {
    const skill = await skillService.findById(skillId);
    expect(skill).not.toBeNull();
    expect(skill!.name).toBe('WorkflowSkill');
  });

  it('queries skill by name', async () => {
    const skill = await skillService.findByName('WorkflowSkill');
    expect(skill).not.toBeNull();
  });

  it('updates skill description', async () => {
    const updated = await skillService.update({
      id: skillId,
      description: 'Updated skill description',
    });
    expect(updated).not.toBeNull();
  });

  it('deletes skill and verifies it is gone', async () => {
    await skillService.delete(skillId);
    const found = await skillService.findById(skillId);
    expect(found).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 5. Trigger CRUD Workflow
// ---------------------------------------------------------------------------
describe('Trigger CRUD Workflow', () => {
  let agencyId: string;
  let triggerId: string;

  beforeAll(async () => {
    const agency = await agencyService.createAgency({
      name: 'TriggerAgency',
      description: 'Agency for trigger tests',
      outputPath: '/tmp/trigger-test',
      outputFormat: 'txt',
      enableDirectChat: false,
    });
    agencyId = agency.id;
  });

  afterAll(async () => {
    await agencyService.deleteAgency(agencyId);
  });

  it('creates a trigger with folderPath, agencyId, isActive', async () => {
    const trigger = await triggerService.createTrigger({
      type: 'file-watch',
      folderPath: '/tmp/trigger-watch',
      agencyId,
      isActive: false,
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(trigger.id).toBeDefined();
    expect(trigger.folderPath).toBe('/tmp/trigger-watch');
    expect(trigger.isActive).toBe(false);
    triggerId = trigger.id;
  });

  it('queries all triggers and finds the created one', async () => {
    const triggers = await triggerService.queryTriggers();
    expect(triggers.length).toBeGreaterThanOrEqual(1);
    const found = triggers.find((t) => t.id === triggerId);
    expect(found).toBeDefined();
  });

  it('queries trigger by ID', async () => {
    const trigger = await triggerService.queryTriggerById(triggerId);
    expect(trigger).not.toBeNull();
    expect(trigger!.folderPath).toBe('/tmp/trigger-watch');
  });

  it('updates trigger isActive', async () => {
    const updated = await triggerService.updateTrigger({
      id: triggerId,
      isActive: true,
    });
    expect(updated).not.toBeNull();
    expect(updated!.isActive).toBe(true);
  });

  it('updates trigger folderPath and filePattern', async () => {
    const updated = await triggerService.updateTrigger({
      id: triggerId,
      folderPath: '/tmp/updated-watch',
      filePattern: '*.md',
    });
    expect(updated).not.toBeNull();
    expect(updated!.folderPath).toBe('/tmp/updated-watch');
    expect(updated!.filePattern).toBe('*.md');
  });

  it('deletes trigger and verifies it is gone', async () => {
    await triggerService.deleteTrigger(triggerId);
    const found = await triggerService.queryTriggerById(triggerId);
    expect(found).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 6. Settings Workflow
// ---------------------------------------------------------------------------
describe('Settings Workflow', () => {
  let settingsId: string;

  it('creates user settings and queries them', async () => {
    const settings = settingsRepo.create({
      toolExecutionMode: 'auto',
      enableStreaming: true,
      defaultTemperature: 0.7,
      defaultMaxTokens: 2048,
      defaultTimeout: 60000,
    });
    const saved = await settingsRepo.save(settings);
    settingsId = saved.id;

    const found = await getUserSettingsByIdUseCase.execute(settingsId);
    expect(found).not.toBeNull();
    expect(found.id).toBe(settingsId);
    expect(found.defaultTemperature).toBe(0.7);
    expect(found.defaultMaxTokens).toBe(2048);
  });

  it('updates temperature and maxTokens', async () => {
    const updated = await updateUserSettingsUseCase.execute({
      id: settingsId,
      defaultTemperature: 0.9,
      defaultMaxTokens: 4096,
    });
    expect(updated).not.toBeNull();
    expect(updated!.defaultTemperature).toBe(0.9);
    expect(updated!.defaultMaxTokens).toBe(4096);
  });

  it('queries again and verifies values persisted', async () => {
    const found = await getUserSettingsByIdUseCase.execute(settingsId);
    expect(found.defaultTemperature).toBe(0.9);
    expect(found.defaultMaxTokens).toBe(4096);
  });

  it('updates toolExecutionMode to manual', async () => {
    const updated = await updateUserSettingsUseCase.execute({
      id: settingsId,
      toolExecutionMode: 'manual',
    });
    expect(updated!.toolExecutionMode).toBe('manual');
  });

  it('updates enableStreaming', async () => {
    const updated = await updateUserSettingsUseCase.execute({
      id: settingsId,
      enableStreaming: false,
    });
    expect(updated!.enableStreaming).toBe(false);
  });

  it('getOrCreateDefault creates settings when none exist', async () => {
    // Delete all existing settings first, then call without ID
    await settingsRepo.delete(settingsId);
    const created = await getOrCreateDefaultUserSettingsUseCase.execute();
    expect(created.id).toBeDefined();
    expect(created.toolExecutionMode).toBe('auto');
  });
});

// ---------------------------------------------------------------------------
// 7. Model/Provider Workflow
// ---------------------------------------------------------------------------
describe('Model/Provider Workflow', () => {
  let providerId: string;
  let modelId: string;

  it('creates a provider', async () => {
    const provider = await providerService.createProvider({
      name: ProviderName.OPENAI,
      baseUrl: 'https://api.test.com/v1',
      apiKey: 'test-key-123',
    });
    expect(provider.id).toBeDefined();
    expect(provider.name).toBe(ProviderName.OPENAI);
    expect(provider.baseUrl).toBe('https://api.test.com/v1');
    providerId = provider.id;
  });

  it('queries all providers', async () => {
    const providers = await providerService.queryProviders();
    expect(providers.length).toBeGreaterThanOrEqual(1);
    const found = providers.find((p) => p.id === providerId);
    expect(found).toBeDefined();
  });

  it('queries provider by ID', async () => {
    const provider = await providerService.queryProviderById(providerId);
    expect(provider).not.toBeNull();
    expect(provider!.name).toBe(ProviderName.OPENAI);
  });

  it('updates provider name', async () => {
    const updated = await providerService.updateProvider({
      id: providerId,
      name: ProviderName.ANTHROPIC,
    });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe(ProviderName.ANTHROPIC);
  });

  it('creates a model for the provider', async () => {
    const model = await modelService.createModel({
      providerId,
      name: 'test-model-v1',
      supportsTools: true,
      supportsStreaming: true,
      contextWindow: 128000,
    });
    expect(model.id).toBeDefined();
    expect(model.name).toBe('test-model-v1');
    modelId = model.id;
  });

  it('queries all models', async () => {
    const models = await modelService.queryModels();
    expect(models.length).toBeGreaterThanOrEqual(1);
  });

  it('queries model by ID with provider relation', async () => {
    const model = await modelService.queryModelById(modelId);
    expect(model).not.toBeNull();
    expect(model!.name).toBe('test-model-v1');
    expect(model!.provider).toBeDefined();
  });

  it('queries models by provider', async () => {
    const models = await modelService.queryModelsByProvider(providerId);
    expect(models.length).toBeGreaterThanOrEqual(1);
    expect(models.some((m) => m.id === modelId)).toBe(true);
  });

  it('updates model name', async () => {
    const updated = await modelService.updateModel(modelId, { name: 'test-model-v2' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('test-model-v2');
  });

  it('deletes model', async () => {
    await modelService.deleteModel(modelId);
    const found = await modelService.queryModelById(modelId);
    expect(found).toBeNull();
  });

  it('deletes provider', async () => {
    await providerService.deleteProvider(providerId);
    const found = await providerService.queryProviderById(providerId);
    expect(found).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 8. Steps Workflow
// ---------------------------------------------------------------------------
describe('Steps Workflow', () => {
  let agencyId: string;

  beforeAll(async () => {
    const agency = await agencyService.createAgency({
      name: 'StepsAgency',
      description: 'Agency for steps tests',
      outputPath: '/tmp/steps-test',
      outputFormat: 'md',
      enableDirectChat: false,
    });
    agencyId = agency.id;
  });

  afterAll(async () => {
    await agencyService.deleteAgency(agencyId);
  });

  it('queries steps by agency and finds entrypoint', async () => {
    const steps = await stepService.queryStepsByAgency(agencyId);
    expect(steps.length).toBeGreaterThanOrEqual(1);
    expect(steps.some((s) => s.name === 'Entrypoint')).toBe(true);
  });

  it('creates an additional step', async () => {
    const step = await stepService.createStep({
      agencyId,
      name: 'Processing Step',
      description: 'Processes data',
      order: 1,
    });
    expect(step.id).toBeDefined();
    expect(step.name).toBe('Processing Step');
    expect(step.order).toBe(1);
  });

  it('queries all steps with pagination', async () => {
    const result = await stepService.querySteps({ limit: 10, offset: 0 });
    expect(result.data.length).toBeGreaterThanOrEqual(2);
    expect(result.total).toBeGreaterThanOrEqual(2);
  });

  it('updates a step', async () => {
    const steps = await stepService.queryStepsByAgency(agencyId);
    const processingStep = steps.find((s) => s.name === 'Processing Step');
    expect(processingStep).toBeDefined();

    const updated = await stepService.updateStep({
      id: processingStep!.id,
      name: 'Updated Processing Step',
      description: 'Updated description',
    });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('Updated Processing Step');
  });

  it('deletes a step', async () => {
    const steps = await stepService.queryStepsByAgency(agencyId);
    const processingStep = steps.find((s) => s.name === 'Updated Processing Step');
    expect(processingStep).toBeDefined();

    await stepService.deleteStep(processingStep!.id);
    const found = await stepService.queryStepById(processingStep!.id);
    expect(found).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 9. Tasks Workflow
// ---------------------------------------------------------------------------
describe('Tasks Workflow', () => {
  let agencyId: string;

  beforeAll(async () => {
    const agency = await agencyService.createAgency({
      name: 'TasksAgency',
      description: 'Agency for tasks tests',
      outputPath: '/tmp/tasks-test',
      outputFormat: 'md',
      enableDirectChat: false,
    });
    agencyId = agency.id;
  });

  afterAll(async () => {
    await agencyService.deleteAgency(agencyId);
  });

  it('creates tasks via createMany', async () => {
    const tasks = await taskRepo.createMany([
      { type: 'agency' as const, agencyId, input: 'Task 1' },
      { type: 'agency' as const, agencyId, input: 'Task 2' },
    ]);
    expect(tasks.length).toBe(2);
    expect(tasks[0].status).toBe('pending');
    expect(tasks[1].status).toBe('pending');
  });

  it('queries all tasks', async () => {
    const tasks = await taskRepo.findAll();
    expect(tasks.length).toBeGreaterThanOrEqual(2);
  });

  it('queries tasks by agency', async () => {
    const tasks = await taskRepo.findByAgencyId(agencyId);
    expect(tasks.length).toBeGreaterThanOrEqual(2);
  });

  it('queries tasks by status', async () => {
    const pending = await taskRepo.findByStatus('pending');
    expect(pending.length).toBeGreaterThanOrEqual(2);
  });

  it('updates task status', async () => {
    const tasks = await taskRepo.findByAgencyId(agencyId);
    const task = tasks[0];
    await taskRepo.updateStatus(task.id, 'running');
    const updated = await taskRepo.findById(task.id);
    expect(updated!.status).toBe('running');
  });

  it('updates task input', async () => {
    const tasks = await taskRepo.findByAgencyId(agencyId);
    const task = tasks[0];
    const updated = await taskRepo.update({ id: task.id, input: 'Updated input' });
    expect(updated!.input).toBe('Updated input');
  });

  it('deletes a task', async () => {
    const tasks = await taskRepo.findByAgencyId(agencyId);
    const task = tasks[0];
    await taskRepo.delete(task.id);
    const found = await taskRepo.findById(task.id);
    expect(found).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 10. Skill File Management
// ---------------------------------------------------------------------------
describe('Skill File Management', () => {
  let skillId: string;

  beforeAll(async () => {
    const skill = await skillService.create({
      name: 'FileTestSkill',
      description: 'Skill for file management tests',
    });
    skillId = skill!.id;
  });

  afterAll(async () => {
    await skillService.delete(skillId);
  });

  it('creates a file for the skill', async () => {
    const file = await skillService.createFile({
      skillId,
      path: 'helpers/utils.md',
      content: '# Utils\nHelper content',
    });
    expect(file.id).toBeDefined();
    expect(file.path).toBe('helpers/utils.md');
  });

  it('queries files by skill ID', async () => {
    const files = await skillService.findFilesBySkillId(skillId);
    expect(files.length).toBeGreaterThanOrEqual(1);
  });

  it('updates a file content', async () => {
    const files = await skillService.findFilesBySkillId(skillId);
    const file = files.find((f) => f.path === 'helpers/utils.md');
    expect(file).toBeDefined();

    const updated = await skillService.updateFile({
      id: file!.id,
      content: '# Updated Utils\nNew content',
    });
    expect(updated).not.toBeNull();
  });

  it('deletes a file', async () => {
    const files = await skillService.findFilesBySkillId(skillId);
    const file = files.find((f) => f.path === 'helpers/utils.md');
    expect(file).toBeDefined();

    await skillService.deleteFile(file!.id);
    const remaining = await skillService.findFilesBySkillId(skillId);
    const stillExists = remaining.find((f) => f.path === 'helpers/utils.md');
    expect(stillExists).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 11. Cross-entity Relationships
// ---------------------------------------------------------------------------
describe('Cross-entity Relationships', () => {
  it('assigns model to agent via update', async () => {
    const provider = await providerService.createProvider({
      name: ProviderName.GROQ,
      baseUrl: 'https://api.rel.com',
    });
    const model = await modelService.createModel({
      providerId: provider.id,
      name: 'rel-model',
    });

    const agent = await agentService.createAgent({
      name: 'ModelAgent',
      description: 'Agent with model',
      systemPrompt: 'test',
    });

    // Assign model via updateAgent (modelId is handled in update, not create)
    const updated = await agentService.updateAgent({
      id: agent.id,
      modelId: model.id,
    });
    expect(updated).not.toBeNull();
    expect(updated!.model).not.toBeNull();
    expect(updated!.model!.name).toBe('rel-model');

    await agentService.deleteAgent(agent.id);
    await modelService.deleteModel(model.id);
    await providerService.deleteProvider(provider.id);
  });

  it('creates agency with steps and assigns agent to step', async () => {
    const agent = await agentService.createAgent({
      name: 'StepAgent',
      description: 'Agent for step assignment',
      systemPrompt: 'test',
    });

    const agency = await agencyService.createAgency({
      name: 'StepAssignAgency',
      description: 'd',
      outputPath: '/tmp/step-assign',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const steps = await stepService.queryStepsByAgency(agency.id);
    const entrypoint = steps.find((s) => s.name === 'Entrypoint');
    expect(entrypoint).toBeDefined();

    const updated = await stepService.updateStep({
      id: entrypoint!.id,
      agentId: agent.id,
    });
    expect(updated).not.toBeNull();

    await agencyService.deleteAgency(agency.id);
    await agentService.deleteAgent(agent.id);
  });
});

// ---------------------------------------------------------------------------
// 12. Edge Cases
// ---------------------------------------------------------------------------
describe('Edge Cases', () => {
  it('query non-existent agent by ID returns null', async () => {
    const found = await agentService.queryAgentById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });

  it('query non-existent agency by ID returns null', async () => {
    const found = await agencyService.queryAgencyById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });

  it('query non-existent command by ID returns null', async () => {
    const found = await commandService.queryCommandById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });

  it('query non-existent skill by ID returns null', async () => {
    const found = await skillService.findById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });

  it('query non-existent trigger by ID returns null', async () => {
    const found = await triggerService.queryTriggerById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });

  it('update non-existent agent throws on constraint violation', async () => {
    // AgentService.updateAgent uses repository.save which attempts an INSERT
    // when the entity doesn't exist, causing a NOT NULL constraint failure
    await expect(
      agentService.updateAgent({
        id: '00000000-0000-0000-0000-000000000000',
        name: 'Ghost',
      }),
    ).rejects.toThrow();
  });

  it('update non-existent agency returns null', async () => {
    const result = await agencyService.updateAgency({
      id: '00000000-0000-0000-0000-000000000000',
      name: 'Ghost',
    });
    expect(result).toBeNull();
  });

  it('update non-existent trigger returns null', async () => {
    const result = await triggerService.updateTrigger({
      id: '00000000-0000-0000-0000-000000000000',
      isActive: true,
    });
    expect(result).toBeNull();
  });

  it('delete non-existent trigger returns null', async () => {
    const result = await triggerService.deleteTrigger('00000000-0000-0000-0000-000000000000');
    expect(result).toBeNull();
  });

  it('delete already deleted agent handles gracefully', async () => {
    const agent = await agentService.createAgent({
      name: 'Ephemeral',
      description: 'd',
      systemPrompt: 's',
    });
    await agentService.deleteAgent(agent.id);
    // Second delete should not throw
    await agentService.deleteAgent(agent.id);
  });

  it('delete already deleted command handles gracefully', async () => {
    const agent = await agentService.createAgent({
      name: 'TmpAgent',
      description: 'd',
      systemPrompt: 's',
    });
    const cmd = await commandService.createCommand({
      name: 'TmpCmd',
      description: 'd',
      agentId: agent.id,
    });
    await commandService.deleteCommand(cmd.id);
    // Second delete should not throw
    await commandService.deleteCommand(cmd.id);
    await agentService.deleteAgent(agent.id);
  });

  it('queries empty results gracefully', async () => {
    const commands = await commandService.queryCommandsByAgent(
      '00000000-0000-0000-0000-000000000000',
    );
    expect(commands).toEqual([]);
  });

  it('creates agent with optional parameters', async () => {
    const agent = await agentService.createAgent({
      name: 'FullAgent',
      description: 'Agent with all optional params',
      systemPrompt: 'test',
      temperature: 0.5,
      maxTokens: 1024,
      topP: 0.95,
      presencePenalty: 0.1,
      frequencyPenalty: 0.2,
    });
    expect(agent.id).toBeDefined();
    expect(agent.temperature).toBe(0.5);
    expect(agent.maxTokens).toBe(1024);
    await agentService.deleteAgent(agent.id);
  });

  it('creates agency with different output formats', async () => {
    for (const format of ['md', 'txt', 'json'] as const) {
      const agency = await agencyService.createAgency({
        name: `Agency-${format}`,
        description: 'd',
        outputPath: `/tmp/${format}`,
        outputFormat: format,
        enableDirectChat: false,
      });
      expect(agency.outputFormat).toBe(format);
      await agencyService.deleteAgency(agency.id);
    }
  });

  it('creates multiple tasks in batch', async () => {
    const agency = await agencyService.createAgency({
      name: 'BatchAgency',
      description: 'd',
      outputPath: '/tmp/batch',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const tasks = await taskRepo.createMany([
      { type: 'agency' as const, agencyId: agency.id, input: 'Batch 1' },
      { type: 'agency' as const, agencyId: agency.id, input: 'Batch 2' },
      { type: 'agency' as const, agencyId: agency.id, input: 'Batch 3' },
    ]);
    expect(tasks.length).toBe(3);
    expect(tasks.every((t) => t.status === 'pending')).toBe(true);

    await agencyService.deleteAgency(agency.id);
  });

  it('skill file path validation rejects unsafe paths', async () => {
    const skill = await skillService.create({
      name: 'UnsafePathSkill',
      description: 'test',
    });

    await expect(
      skillService.createFile({
        skillId: skill!.id,
        path: '../../../etc/passwd',
        content: 'malicious',
      }),
    ).rejects.toThrow();

    await skillService.delete(skill!.id);
  });
});
