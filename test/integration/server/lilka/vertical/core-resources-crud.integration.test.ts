import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { createLilkaAppHarness, type LilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

const claudePluginFixturePath = path.resolve(__dirname, '../../../../fixtures/plugins/claude-hooks-plugin');

describe('Core resources CRUD over real tRPC/HTTP', () => {
  let harness: LilkaAppHarness<true, false>;

  beforeAll(async () => {
    harness = await createLilkaAppHarness({
      skipSeeds: true,
      prefix: 'lilka-core-crud',
    });
  }, 60_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('creates, queries, updates, and deletes providers and models via tRPC', async () => {
    const trpc = harness.trpcClient;
    const provider = await trpc.providerRouter.createProvider.mutate({
      name: 'custom-trpc-provider',
      baseUrl: 'https://api.custom.com/v1',
    });
    expect(provider.id).toBeDefined();

    const providers = await trpc.providerRouter.queryProviders.query();
    expect(providers.some((entry) => entry.id === provider.id)).toBe(true);

    const foundProvider = await trpc.providerRouter.queryProviderById.query(provider.id);
    expect(foundProvider?.id).toBe(provider.id);

    const updatedProvider = await trpc.providerRouter.updateProvider.mutate({
      id: provider.id,
      name: 'custom-trpc-provider-updated',
    });
    expect(updatedProvider?.name).toBe('custom-trpc-provider-updated');

    const model = await trpc.modelRouter.createModel.mutate({
      providerId: provider.id,
      name: 'gpt-4-trpc',
    });
    expect(model.id).toBeDefined();

    const allModels = await trpc.modelRouter.queryModels.query();
    expect(allModels.some((entry) => entry.id === model.id)).toBe(true);

    const byProvider = await trpc.modelRouter.queryModelsByProvider.query({ providerId: provider.id });
    expect(byProvider.some((entry) => entry.id === model.id)).toBe(true);

    await trpc.modelRouter.deleteModel.mutate({ id: model.id });
    const afterDeleteModel = await trpc.modelRouter.queryModelById.query({ id: model.id });
    expect(afterDeleteModel).toBeNull();

    await trpc.providerRouter.deleteProvider.mutate(provider.id);
    const afterDeleteProvider = await trpc.providerRouter.queryProviderById.query(provider.id);
    expect(afterDeleteProvider).toBeNull();
  });

  it('creates, queries, updates, and deletes agents via tRPC', async () => {
    const trpc = harness.trpcClient;
    const agent = await trpc.agentRouter.createAgent.mutate({
      name: 'TRPC CRUD Agent',
      description: 'Vertical CRUD test agent',
      systemPrompt: 'You are helpful',
    });
    expect(agent.id).toBeDefined();

    const all = await trpc.agentRouter.queryAgents.query();
    expect(all.some((entry) => entry.id === agent.id)).toBe(true);

    const found = await trpc.agentRouter.queryAgentById.query({ id: agent.id });
    expect(found.name).toBe('TRPC CRUD Agent');

    const updated = await trpc.agentRouter.updateAgent.mutate({
      id: agent.id,
      name: 'Updated TRPC CRUD Agent',
    });
    expect(updated.name).toBe('Updated TRPC CRUD Agent');

    await trpc.agentRouter.deleteAgent.mutate({ id: agent.id });
    await expect(trpc.agentRouter.queryAgentById.query({ id: agent.id })).rejects.toThrow();
  });

  it('creates, queries, updates, and deletes lines (agencies) and tasks via tRPC', async () => {
    const trpc = harness.trpcClient;
    const line = await trpc.lineRouter.createLine.mutate({
      name: 'TRPC CRUD Line',
      description: 'test',
      outputPath: '/tmp',
      outputFormat: 'md',
    });
    expect(line.id).toBeDefined();

    const allLines = await trpc.lineRouter.queryLines.query();
    expect(allLines.some((entry) => entry.id === line.id)).toBe(true);

    const updatedLine = await trpc.lineRouter.updateLine.mutate({
      id: line.id,
      name: 'Updated TRPC Line',
    });
    expect(updatedLine.name).toBe('Updated TRPC Line');

    const worker = await trpc.agentRouter.createAgent.mutate({
      name: 'Line Task Worker',
      description: 'Executes line station',
      systemPrompt: 'Work.',
    });
    await trpc.stationRouter.createStation.mutate({
      agencyId: line.id,
      agentId: worker.id,
      name: 'Execute',
    });

    const task = await trpc.taskRouter.createTask.mutate({
      type: TaskType.AGENCY,
      agencyId: line.id,
      input: 'trpc crud task',
      autoStart: false,
    });
    expect(task.id).toBeDefined();

    const allTasks = await trpc.taskRouter.queryTasks.query();
    expect(allTasks.some((entry) => entry.id === task.id)).toBe(true);

    const foundTask = await trpc.taskRouter.queryTaskById.query({ id: task.id });
    expect(foundTask?.id).toBe(task.id);

    await trpc.taskRouter.deleteTask.mutate({ id: task.id });
    const afterDeleteTask = await trpc.taskRouter.queryTaskById.query({ id: task.id }).catch(() => null);
    expect(afterDeleteTask).toBeNull();

    await trpc.lineRouter.deleteLine.mutate({ id: line.id });
    await expect(trpc.lineRouter.queryLineById.query({ id: line.id })).rejects.toThrow();
    await trpc.agentRouter.deleteAgent.mutate({ id: worker.id });
  });

  it('creates, queries, and deletes skills via tRPC', async () => {
    const trpc = harness.trpcClient;
    const projectDir = harness.workspace.mkdir('skills-project');
    execFileSync('git', ['init', '-b', 'main', projectDir], { stdio: 'ignore' });
    const project = await trpc.projectRouter.createProject.mutate({
      name: 'Skills CRUD project',
      localFolderPath: projectDir,
    });
    const name = `TrpcSkill-${randomUUID().slice(0, 8)}`;
    const skill = await trpc.skillRouter.createSkill.mutate({
      projectId: project.id,
      name,
      description: 'trpc crud test skill',
    });
    expect(skill?.id).toBeDefined();

    const allSkills = await trpc.skillRouter.querySkills.query({ projectId: project.id });
    expect(allSkills.some((entry) => entry.id === skill!.id && entry.name === name)).toBe(true);

    const found = await trpc.skillRouter.querySkillById.query({ id: skill!.id });
    expect(found?.id).toBe(skill!.id);

    await trpc.skillRouter.deleteSkill.mutate({ id: skill!.id });
    const afterDelete = await trpc.skillRouter.querySkillById.query({ id: skill!.id });
    expect(afterDelete).toBeNull();
  });

  it('creates, queries, and deletes triggers via tRPC', async () => {
    const trpc = harness.trpcClient;
    const projectDir = harness.workspace.mkdir('triggers-project');
    execFileSync('git', ['init', '-b', 'main', projectDir], { stdio: 'ignore' });
    const project = await trpc.projectRouter.createProject.mutate({
      name: 'Triggers CRUD project',
      localFolderPath: projectDir,
    });
    const line = await trpc.lineRouter.createLine.mutate({
      name: 'Trigger CRUD line',
      description: 'Target',
      projectId: project.id,
    });
    const trigger = await trpc.triggerRouter.createTrigger.mutate({
      projectId: project.id,
      type: TriggerType.FILE_WATCH,
      folderPath: projectDir,
      agencyId: line.id,
      isActive: false,
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(trigger.id).toBeDefined();

    const list = await trpc.triggerRouter.queryTriggers.query({ projectId: project.id });
    expect(list.some((entry) => entry.id === trigger.id)).toBe(true);

    await trpc.triggerRouter.deleteTrigger.mutate({ projectId: project.id, id: trigger.id });
    const found = await trpc.triggerRouter.queryTriggerById.query({ projectId: project.id, id: trigger.id });
    expect(found).toBeNull();
  });

  it('imports a Claude plugin fixture via tRPC as disabled scoped Hooks with Agent Actions', async () => {
    const trpc = harness.trpcClient;
    const projectDir = harness.workspace.mkdir('plugins-project');
    execFileSync('git', ['init', '-b', 'main', projectDir], { stdio: 'ignore' });
    const project = await trpc.projectRouter.createProject.mutate({
      name: 'Plugins CRUD project',
      localFolderPath: projectDir,
    });

    const imported = await trpc.pluginRouter.importPlugin.mutate({
      sourcePath: claudePluginFixturePath,
      scope: 'project',
      projectId: project.id,
      format: 'claude',
    });
    const trusted = await harness.app.get(NativePluginService).setTrust(imported.id, true);
    const hookComponents = trusted.components.filter((component) => component.projectionType === 'hook');
    expect(hookComponents.length).toBe(3);

    const definitions = await harness.dataSource
      .getRepository(HookDefinitionEntity)
      .find({ where: { ownerType: 'project', ownerId: project.id }, relations: { actions: true } });
    const mapped = definitions.filter((definition) => hookComponents.some((component) => component.projectionId === definition.id));
    expect(mapped.map((definition) => definition.event).sort()).toEqual(['session_end', 'session_start', 'tool_calling_after']);
    expect(mapped.every((definition) => definition.enabled === false)).toBe(true);
    expect(mapped.every((definition) => definition.actions.length === 1 && definition.actions[0]?.kind === 'agent')).toBe(true);
    expect(await harness.dataSource.getRepository(HookActionEntity).count()).toBeGreaterThanOrEqual(2);
  });

  it('queries and updates user settings via tRPC', async () => {
    const trpc = harness.trpcClient;
    const settings = await trpc.userSettingsRouter.queryUserSettings.query();
    expect(settings.id).toBeTruthy();

    const updated = await trpc.userSettingsRouter.updateUserSettings.mutate({
      id: settings.id,
      defaultTemperature: 0.5,
    });
    expect(updated?.defaultTemperature).toBeCloseTo(0.5);
  });
});
