import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { AppearanceIconEntity } from '@/server/lilka/icons/domain/entities/appearance-icon.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { AppearanceThemeEntity } from '@/server/lilka/themes/domain/entities/appearance-theme.entity';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '@/server/lilka/tools/domain/entities/tool-group.entity';
import { ToolGroupsSeed } from '@/server/lilka/tools/outbound/bootstrap/tool-groups.seed';
import { ToolMetadataSyncSeed } from '@/server/lilka/tools/outbound/bootstrap/tool-metadata-sync.seed';
import { DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { LilkaToolsOrchestrator } from '@/server/lilka/tools/outbound/tools/lilka-orchestrator';
import { ModelPurpose } from '@/server/shared/enums/ai/model-purpose.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createLilkaAppHarness, type LilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

describe('Lilka server workflows over real tRPC/HTTP', () => {
  let harness: LilkaAppHarness<true, false>;
  let projectDir: string;

  beforeAll(async () => {
    harness = await createLilkaAppHarness({
      skipSeeds: true,
      prefix: 'lilka-server-workflows',
    });
    await harness.app.get(ToolGroupsSeed).seedGroups();
    harness.app.get(LilkaToolsOrchestrator).registerAll();
    await harness.app.get(DotAgentsScriptToolsSeed).runBootstrap();
    await harness.app.get(DotAgentsToolLoaderService).loadUserScriptTools();
    await harness.app.get(ToolMetadataSyncSeed).sync();

    projectDir = harness.workspace.mkdir('workflow-repo');
    execFileSync('git', ['init', '--quiet', projectDir]);
  }, 60_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('exercises provider, model, agent, line, station, task, project, snapshot, theme, icons, tools, and filesystem through tRPC with DB confirmation', async () => {
    const trpc = harness.trpcClient;
    const provider = await trpc.providerRouter.createProvider.mutate({
      name: 'nvidia-vertical',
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
      name: 'NVIDIA Server Vertical Agent',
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

    const commandProject = await trpc.projectRouter.createProject.mutate({ name: 'NVIDIA Commands Project', localFolderPath: projectDir });
    const command = await trpc.commandRouter.createCommand.mutate({
      projectId: commandProject.id,
      name: 'NVIDIA Server Command',
      description: 'Command endpoint coverage',
      inputTemplate: 'Validate {{input}} with NVIDIA model',
    });
    const agentCommands = await trpc.commandRouter.queryCommands.query({ projectId: commandProject.id });
    const updatedCommand = await trpc.commandRouter.updateCommand.mutate({
      id: command.id,
      projectId: commandProject.id,
      inputTemplate: 'Updated {{input}} with NVIDIA model',
    });

    const childAgency = await trpc.lineRouter.createLine.mutate({
      name: 'NVIDIA Server Subagency',
      description: 'Nested agency used by endpoint coverage',
      outputPath: './outputs/nvidia-server-e2e/sub',
    });
    const agency = await trpc.lineRouter.createLine.mutate({
      name: 'NVIDIA Server Agency',
      description: 'Agency used by endpoint coverage',
      outputPath: './outputs/nvidia-server-e2e',
    });
    const firstStep = await trpc.stationRouter.createStation.mutate({ agencyId: agency.id, agentId: agent.id, name: 'Plan' });
    const childStep = await trpc.stationRouter.createStation.mutate({ agencyId: agency.id, subAgencyId: childAgency.id, name: 'Delegate' });
    const gateStep = await trpc.stationRouter.createStation.mutate({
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
      name: 'NVIDIA Server Project',
      emoji: 'NV',
      description: 'Project endpoint coverage',
      localFolderPath: projectDir,
    });
    const withAgent = await trpc.projectRouter.linkAgent.mutate({ projectId: project.id, agentId: agent.id });
    const withAgency = await trpc.projectRouter.linkAgency.mutate({ projectId: project.id, agencyId: agency.id });
    const withConversation = await trpc.projectRouter.addConversation.mutate({ projectId: project.id, conversationId: conversation.id });
    const remoteProjects = await trpc.projectRouter.importRemoteProjects.mutate([
      {
        id: 'remote-nvidia-server-vertical',
        name: 'Shared NVIDIA Server Project',
        emoji: 'NV',
        description: 'Remote project sharing snapshot',
        visibility: ProjectVisibility.SHARED,
        ownerId: 'nvidia-server-owner',
        inviteCode: 'NVIDIA-E2E',
        version: 3,
      },
    ]);

    const theme = await trpc.appearanceThemeRouter.saveAppearanceTheme.mutate({
      activate: true,
      name: 'NVIDIA Server Theme',
      description: 'Theme with background, texture and editor highlights',
      tokens: { '--lk-bg': '#101014', '--lk-fg': '#f5f5f5' },
      background: { kind: 'texture', texture: 'grid', opacity: 0.24 },
      editor: { highlights: { selection: '#334155', cursor: '#22c55e' } },
      ui: { radius: 8 },
      preview: { swatches: ['#101014', '#22c55e'] },
    });
    const icon = await trpc.appearanceIconRouter.saveAppearanceIcon.mutate({
      activate: true,
      name: 'NVIDIA Server Icons',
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
    expect(remoteProjects.some((item) => item.name === 'Shared NVIDIA Server Project')).toBe(true);
    expect(theme.background?.texture).toBe('grid');
    expect(icon.name).toBe('NVIDIA Server Icons');
    expect(resolvedIcons.length).toBe(1);
    expect(rootEntries.length).toBeGreaterThan(0);
    expect(agentCommands.map((item) => item.id)).toContain(command.id);
    expect(updatedCommand.inputTemplate).toBe('Updated {{input}} with NVIDIA model');

    const ds = harness.dataSource;
    const savedProvider = await ds.getRepository(ProviderEntity).findOneByOrFail({ id: provider.id });
    const savedModel = await ds.getRepository(ModelEntity).findOne({ where: { id: model.id }, relations: ['provider'] });
    const savedAgent = await ds.getRepository(AgentEntity).findOne({ where: { id: agent.id }, relations: ['model', 'model.provider'] });
    const savedAgency = await ds.getRepository(AgencyEntity).findOneByOrFail({ id: agency.id });
    const savedSteps = await ds.getRepository(StepEntity).find({ where: { agencyId: agency.id }, order: { name: 'ASC' } });
    const savedTask = await ds.getRepository(TaskEntity).findOneByOrFail({ id: task.id });
    const savedConversation = await ds.getRepository(ConversationEntity).findOneByOrFail({ id: conversation.id });
    const savedProject = await ds.getRepository(ProjectEntity).findOneByOrFail({ id: project.id });
    const savedRemoteProject = await ds.getRepository(ProjectEntity).findOneByOrFail({ remoteId: 'remote-nvidia-server-vertical' });
    const savedTheme = await ds.getRepository(AppearanceThemeEntity).findOneByOrFail({ id: theme.id });
    const savedIcon = await ds.getRepository(AppearanceIconEntity).findOneByOrFail({ id: icon.id });
    const savedCommand = await ds.getRepository(CommandEntity).findOneByOrFail({ id: command.id });
    const savedToolGroups = await ds.getRepository(ToolGroupEntity).find();
    const savedTools = await ds.getRepository(ToolEntity).find({ relations: ['group'] });

    expect(savedProvider.name).toBe('nvidia-vertical');
    expect(savedModel?.provider.id).toBe(provider.id);
    expect(savedAgent?.model?.provider.name).toBe('nvidia-vertical');
    expect(savedAgency.name).toBe('NVIDIA Server Agency');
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

  it('links a line to a project and binds line task conversations by linkedTaskId', async () => {
    const trpc = harness.trpcClient;
    const agent = await trpc.agentRouter.createAgent.mutate({
      name: 'Project Agencies Agent',
      description: 'Agent for project agency workflow',
      systemPrompt: 'Execute tasks.',
    });
    const agency = await trpc.lineRouter.createLine.mutate({
      name: 'Project Agencies Workflow',
      description: 'Agency linked to a project for kanban monitoring',
      outputPath: './outputs/project-agencies',
    });
    await trpc.stationRouter.createStation.mutate({ agencyId: agency.id, agentId: agent.id, name: 'Work' });

    const project = await trpc.projectRouter.createProject.mutate({
      name: 'Agencies Tab Project',
      emoji: 'KA',
      description: 'Project used to validate agencies tab data flow',
      localFolderPath: projectDir,
    });
    await trpc.projectRouter.linkAgency.mutate({ projectId: project.id, agencyId: agency.id });

    const task = await trpc.taskRouter.createTask.mutate({
      type: TaskType.AGENCY,
      agencyId: agency.id,
      input: 'Monitor this task on the project kanban',
      autoStart: false,
    });

    const conversation = await trpc.conversationRouter.createConversation.mutate({
      kind: ConversationKind.AGENCY,
      surface: ConversationSurface.CHAT,
      targetId: agency.id,
      targetName: agency.name,
      title: 'Monitor this task on the project kanban',
      linkedTaskId: task.id,
      projectId: project.id,
    });

    const projectConversations = await trpc.conversationRouter.queryConversations.query({ projectId: project.id });
    const linked = projectConversations.find((item) => item.linkedTaskId === task.id);

    expect(linked?.id).toBe(conversation.id);
    expect(linked?.kind).toBe('agency');
    expect(linked?.targetId).toBe(agency.id);

    const projectRecord = await trpc.projectRouter.queryProjectById.query({ id: project.id });
    expect(projectRecord?.linkedAgencyIds).toContain(agency.id);
  });
});
