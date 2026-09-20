import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createTRPCClient, httpLink } from '@trpc/client';
import type { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AppearanceIconEntity } from '@/server/lilka/appearance-icons/domain/entities/appearance-icon.entity';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '@/server/lilka/tools/domain/entities/tool-group.entity';
import { ModelPurpose } from '@/server/shared/enums/ai/model-purpose.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createE2EApp, e2eModules } from './setup';

const workspace = mkdtempSync(join(tmpdir(), 'lilka-server-workflows-'));
execFileSync('git', ['init', '--quiet', workspace]);

let app: any;
let baseUrl: string;
let moduleRef: any;
let trpc: any;

beforeAll(async () => {
  ({ app, baseUrl, moduleRef } = await createE2EApp(
    [
      e2eModules.providers,
      e2eModules.models,
      e2eModules['user-settings'],
      e2eModules.agents,
      e2eModules.agencies,
      e2eModules.steps,
      e2eModules.tasks,
      e2eModules.projects,
      e2eModules.conversations,
      e2eModules.messages,
      e2eModules['workspace-tools'],
      e2eModules.skills,
      e2eModules.filesystem,
      e2eModules['appearance-themes'],
      e2eModules['appearance-icons'],
    ],
    { runToolBootstrap: true },
  ));

  trpc = createTRPCClient<any>({
    links: [httpLink({ url: `${baseUrl}/trpc` })],
  });
});

afterAll(async () => {
  await app?.close();
  rmSync(workspace, { recursive: true, force: true });
});

function repository<T extends object>(entity: new () => T): Repository<T> {
  return moduleRef.get(getRepositoryToken(entity));
}

describe('Lilka server workflows E2E', () => {
  it('exercises NVIDIA-backed agent, agency, task, project, sharing snapshot, theme, icons, tools, and filesystem through endpoints with DB confirmation', async () => {
    const provider = await trpc.providerRouter.createProvider.mutate({
      name: 'nvidia-e2e',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      apiKey: 'test-nvidia-key',
    });
    const model = await trpc.modelRouter.createModel.mutate({
      providerId: provider.id,
      name: 'nvidia/llama-3.1-nemotron-nano-8b-v1',
      supportsTools: true,
      supportsStreaming: true,
      contextWindow: 128000,
    });
    const settings = await trpc.userSettingsRouter.queryUserSettings.query();
    await trpc.userSettingsRouter.addModelPreference.mutate({ settingsId: settings.id, purpose: ModelPurpose.General, modelId: model.id });

    const agent = await trpc.agentRouter.createAgent.mutate({
      name: 'NVIDIA Server E2E Agent',
      description: 'Endpoint and DB validation agent',
      systemPrompt: 'Return concise validation output.',
      modelId: model.id,
      temperature: 0.1,
      maxTokens: 256,
    });
    const toolGroups = await trpc.toolGroupRouter.queryToolGroups.query();
    const tools = await trpc.toolRouter.queryTools.query();
    expect(Array.isArray(toolGroups)).toBe(true);
    expect(Array.isArray(tools)).toBe(true);
    expect(toolGroups.length).toBeGreaterThan(0);
    expect(tools.length).toBeGreaterThan(0);
    const filesystemGroup = await trpc.toolGroupRouter.queryToolGroupBySlug.query('filesystem');
    const firstTool = await trpc.toolRouter.queryToolById.query(tools[0].id);
    expect(filesystemGroup?.slug).toBe('filesystem');
    expect(firstTool?.id).toBe(tools[0].id);

    const commandProject = await trpc.projectRouter.createProject.mutate({ name: 'NVIDIA Commands E2E Project', localFolderPath: workspace });
    const command = await trpc.commandRouter.createCommand.mutate({
      projectId: commandProject.id,
      name: 'NVIDIA Server E2E Command',
      description: 'Command endpoint coverage',
      inputTemplate: 'Validate {{input}} with NVIDIA model',
    });
    const agentCommands = await trpc.commandRouter.queryCommands.query({ projectId: commandProject.id });
    const updatedCommand = await trpc.commandRouter.updateCommand.mutate({
      id: command.id,
      projectId: commandProject.id,
      inputTemplate: 'Updated {{input}} with NVIDIA model',
    });

    const childAgency = await trpc.agencyRouter.createAgency.mutate({
      name: 'NVIDIA Server E2E Subagency',
      description: 'Nested agency used by endpoint coverage',
      outputPath: './outputs/nvidia-server-e2e/sub',
    });
    const agency = await trpc.agencyRouter.createAgency.mutate({
      name: 'NVIDIA Server E2E Agency',
      description: 'Agency used by endpoint coverage',
      outputPath: './outputs/nvidia-server-e2e',
    });
    const firstStep = await trpc.stepRouter.createStep.mutate({ agencyId: agency.id, agentId: agent.id, name: 'Plan' });
    const childStep = await trpc.stepRouter.createStep.mutate({ agencyId: agency.id, subAgencyId: childAgency.id, name: 'Delegate' });
    const gateStep = await trpc.stepRouter.createStep.mutate({
      agencyId: agency.id,
      agentId: agent.id,
      name: 'Review',
      allowedNextStepIds: [firstStep.id],
    });

    const task = await trpc.taskRouter.createTask.mutate({ type: TaskType.AGENCY, agencyId: agency.id, input: 'Validate Kanban card flow', autoStart: false });
    const completed = await trpc.taskRouter.updateTask.mutate({ id: task.id, status: TaskStatus.COMPLETED, output: 'done' });
    const conversation = await trpc.conversationRouter.createConversation.mutate({
      kind: ConversationKind.AGENT,
      surface: ConversationSurface.CHAT,
      targetId: agent.id,
      targetName: agent.name,
      title: 'NVIDIA endpoint conversation',
    });

    const project = await trpc.projectRouter.createProject.mutate({
      name: 'NVIDIA Server E2E Project',
      emoji: 'NV',
      description: 'Project endpoint coverage',
      localFolderPath: workspace,
    });
    const withAgent = await trpc.projectRouter.linkAgent.mutate({ projectId: project.id, agentId: agent.id });
    const withAgency = await trpc.projectRouter.linkAgency.mutate({ projectId: project.id, agencyId: agency.id });
    const withConversation = await trpc.projectRouter.addConversation.mutate({ projectId: project.id, conversationId: conversation.id });
    const remoteProjects = await trpc.projectRouter.saveRemoteProjects.mutate([
      {
        id: 'remote-nvidia-server-e2e',
        name: 'Shared NVIDIA Server E2E Project',
        emoji: 'NV',
        description: 'Remote project sharing snapshot',
        visibility: ProjectVisibility.SHARED,
        ownerId: 'nvidia-server-e2e-owner',
        inviteCode: 'NVIDIA-E2E',
        version: 3,
      },
    ]);

    const theme = await trpc.appearanceThemeRouter.saveAppearanceTheme.mutate({
      activate: true,
      name: 'NVIDIA Server E2E Theme',
      description: 'Theme with background, texture and editor highlights',
      tokens: { '--lk-bg': '#101014', '--lk-fg': '#f5f5f5' },
      background: { kind: 'texture', texture: 'grid', opacity: 0.24 },
      editor: { highlights: { selection: '#334155', cursor: '#22c55e' } },
      ui: { radius: 8 },
      preview: { swatches: ['#101014', '#22c55e'] },
    });
    const icon = await trpc.appearanceIconRouter.saveAppearanceIcon.mutate({
      activate: true,
      name: 'NVIDIA Server E2E Icons',
      description: 'Icon set endpoint coverage',
      definition: { rules: [{ kind: 'file', extension: '.ts', icon: 'ts' }] },
      assets: { ts: '<svg />' },
      fallback: { icon: 'file' },
    });
    const resolvedIcons = await trpc.appearanceIconRouter.resolveAppearanceIcons.query({ icons: [{ kind: 'file', name: 'index.ts', extension: '.ts' }] });
    const rootEntries = await trpc.filesystemRouter.listDirectory.query({ path: '.' });

    expect(agent.model?.name).toBe('nvidia/llama-3.1-nemotron-nano-8b-v1');
    expect(completed.status).toBe(TaskStatus.COMPLETED);
    expect(withAgent.linkedAgentIds).toContain(agent.id);
    expect(withAgency.linkedAgencyIds).toContain(agency.id);
    expect(withConversation.conversationIds).toContain(conversation.id);
    expect(remoteProjects.some((item: any) => item.name === 'Shared NVIDIA Server E2E Project')).toBe(true);
    expect(theme.background.texture).toBe('grid');
    expect(icon.name).toBe('NVIDIA Server E2E Icons');
    expect(resolvedIcons.length).toBe(1);
    expect(rootEntries.length).toBeGreaterThan(0);
    expect(agentCommands.map((item: any) => item.id)).toContain(command.id);
    expect(updatedCommand.inputTemplate).toBe('Updated {{input}} with NVIDIA model');

    const savedProvider = await repository(ProviderEntity).findOneByOrFail({ id: provider.id });
    const savedModel = await repository(ModelEntity).findOne({ where: { id: model.id }, relations: ['provider'] });
    const savedAgent = await repository(AgentEntity).findOne({ where: { id: agent.id }, relations: ['model', 'model.provider'] });
    const savedAgency = await repository(AgencyEntity).findOneByOrFail({ id: agency.id });
    const savedSteps = await repository(StepEntity).find({ where: { agencyId: agency.id }, order: { name: 'ASC' } });
    const savedTask = await repository(TaskEntity).findOneByOrFail({ id: task.id });
    const savedConversation = await repository(ConversationEntity).findOneByOrFail({ id: conversation.id });
    const savedProject = await repository(ProjectEntity).findOneByOrFail({ id: project.id });
    const savedRemoteProject = await repository(ProjectEntity).findOneByOrFail({ remoteId: 'remote-nvidia-server-e2e' });
    const savedTheme = await repository(AppearanceThemeEntity).findOneByOrFail({ id: theme.id });
    const savedIcon = await repository(AppearanceIconEntity).findOneByOrFail({ id: icon.id });
    const savedCommand = await repository(CommandEntity).findOneByOrFail({ id: command.id });
    const savedToolGroups = await repository(ToolGroupEntity).find();
    const savedTools = await repository(ToolEntity).find({ relations: ['group'] });

    expect(savedProvider.name).toBe('nvidia-e2e');
    expect(savedModel?.provider.id).toBe(provider.id);
    expect(savedAgent?.model?.provider.name).toBe('nvidia-e2e');
    expect(savedAgency.name).toBe('NVIDIA Server E2E Agency');
    expect(savedSteps.map((step) => step.id)).toEqual(expect.arrayContaining([firstStep.id, childStep.id, gateStep.id]));
    expect(savedSteps.find((step) => step.id === childStep.id)?.subAgencyId).toBe(childAgency.id);
    expect(savedSteps.find((step) => step.id === gateStep.id)?.allowedNextStepIds).toEqual([firstStep.id]);
    expect(savedTask.status).toBe(TaskStatus.COMPLETED);
    expect(savedConversation.targetId).toBe(agent.id);
    expect(savedProject.linkedAgentIds).toContain(agent.id);
    expect(savedProject.linkedAgencyIds).toContain(agency.id);
    expect(savedRemoteProject.visibility).toBe(ProjectVisibility.SHARED);
    expect(savedRemoteProject.remoteVersion).toBe(3);
    expect(savedTheme.background?.texture).toBe('grid');
    expect(savedTheme.editor?.highlights?.cursor).toBe('#22c55e');
    expect(savedIcon.assets.ts).toBe('<svg />');
    expect(savedCommand.projectId).toBe(commandProject.id);
    expect(savedToolGroups.some((group) => group.slug === 'filesystem')).toBe(true);
    expect(savedTools.some((tool) => tool.group?.slug === 'filesystem')).toBe(true);
  });
});
