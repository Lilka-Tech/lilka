import { NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  type AddConversationInput,
  ApplyProjectSnapshotInputSchema,
  BuildProjectSnapshotInputSchema,
  type CreateProjectInput,
  DeleteProjectResponseSchema,
  GetProjectSyncStateInputSchema,
  ImportRemoteProjectsInputSchema,
  type LinkAgencyInput,
  type LinkAgentInput,
  LinkProjectToRemoteInputSchema,
  MutationAddConversationInput,
  MutationCreateProjectInput,
  MutationDeleteProjectInput,
  MutationLinkAgencyInput,
  MutationLinkAgentInput,
  MutationRemoveConversationInput,
  MutationUnlinkAgencyInput,
  MutationUnlinkAgentInput,
  MutationUpdateProjectInput,
  ProjectDetailResponseSchema,
  ProjectListResponseSchema,
  ProjectSyncStateResponseSchema,
  QueryProjectByIdInput,
  type RemoveConversationInput,
  SaveRemoteProjectsInputSchema,
  type UnlinkAgencyInput,
  type UnlinkAgentInput,
  type UpdateProjectInput,
} from '@/server/lilka/projects/inbound/dtos/project.dto';
import { toProjectDetailResponse, toProjectListResponse } from '@/server/lilka/projects/inbound/mappers/project-response.mapper';
import { ProjectSnapshotV2Schema } from '@/server/shared/schemas/project-snapshot.schema';
import { ProjectRepository } from '../../domain/repositories/project.repository';
import { AddConversationToProjectUseCase } from '../../domain/use-cases/add-conversation-to-project.use-case';
import { ApplyProjectSnapshotUseCase } from '../../domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '../../domain/use-cases/build-project-snapshot.use-case';
import { CreateProjectUseCase } from '../../domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '../../domain/use-cases/delete-project.use-case';
import { ImportRemoteProjectsUseCase } from '../../domain/use-cases/import-remote-projects.use-case';
import { LinkAgencyToProjectUseCase } from '../../domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '../../domain/use-cases/link-agent-to-project.use-case';
import { LinkProjectToRemoteUseCase } from '../../domain/use-cases/link-project-to-remote.use-case';
import { QueryProjectByIdUseCase } from '../../domain/use-cases/query-project-by-id.use-case';
import { QueryProjectsUseCase } from '../../domain/use-cases/query-projects.use-case';
import { RemoveConversationFromProjectUseCase } from '../../domain/use-cases/remove-conversation-from-project.use-case';
import { UnlinkAgencyFromProjectUseCase } from '../../domain/use-cases/unlink-agency-from-project.use-case';
import { UnlinkAgentFromProjectUseCase } from '../../domain/use-cases/unlink-agent-from-project.use-case';
import { UpdateProjectUseCase } from '../../domain/use-cases/update-project.use-case';

@Router()
export class ProjectRouter {
  constructor(
    @InjectPinoLogger(ProjectRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryProjectsUseCase: QueryProjectsUseCase,
    private readonly queryProjectByIdUseCase: QueryProjectByIdUseCase,
    private readonly createProjectUseCase: CreateProjectUseCase,
    private readonly updateProjectUseCase: UpdateProjectUseCase,
    private readonly deleteProjectUseCase: DeleteProjectUseCase,
    private readonly linkAgentToProjectUseCase: LinkAgentToProjectUseCase,
    private readonly unlinkAgentFromProjectUseCase: UnlinkAgentFromProjectUseCase,
    private readonly linkAgencyToProjectUseCase: LinkAgencyToProjectUseCase,
    private readonly unlinkAgencyFromProjectUseCase: UnlinkAgencyFromProjectUseCase,
    private readonly addConversationToProjectUseCase: AddConversationToProjectUseCase,
    private readonly removeConversationFromProjectUseCase: RemoveConversationFromProjectUseCase,
    private readonly projectRepository: ProjectRepository,
    private readonly buildProjectSnapshotUseCase: BuildProjectSnapshotUseCase,
    private readonly applyProjectSnapshotUseCase: ApplyProjectSnapshotUseCase,
    private readonly linkProjectToRemoteUseCase: LinkProjectToRemoteUseCase,
    private readonly importRemoteProjectsUseCase: ImportRemoteProjectsUseCase,
    private readonly agentRepository: AgentRepository,
    private readonly mcpRepository: McpRepository,
  ) {
    this.logger.setContext(ProjectRouter.name);
  }

  private async toProjectDetail(project: ProjectEntity) {
    const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(project.id);
    if (queryErr) throw queryErr;
    return toProjectDetailResponse(project, queryResult?.conversationIds ?? []);
  }

  @Query({ output: ProjectListResponseSchema })
  async queryProjects() {
    this.logger.info('input={}');
    const projects = await this.queryProjectsUseCase.execute();
    this.logger.info(`completed count=${projects.length}`);
    return toProjectListResponse(projects);
  }

  @Query({ input: QueryProjectByIdInput, output: ProjectDetailResponseSchema.nullable() })
  async queryProjectById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(data.id);
    if (queryErr) throw queryErr;
    if (!queryResult) return null;
    return toProjectDetailResponse(queryResult.project, queryResult.conversationIds);
  }

  @Mutation({ input: MutationCreateProjectInput, output: ProjectDetailResponseSchema })
  async createProject(@Input() data: CreateProjectInput) {
    this.logger.info(`Creating project with name ${data.name}`);
    const [project, createErr] = await this.createProjectUseCase.execute(data);
    if (createErr || !project) throw createErr || new Error('Failed to create project');
    return this.toProjectDetail(project);
  }

  @Mutation({ input: MutationUpdateProjectInput, output: ProjectDetailResponseSchema.nullable() })
  async updateProject(@Input() data: UpdateProjectInput) {
    this.logger.info(`Updating project with id ${data.id}`);
    const project = await this.updateProjectUseCase.execute(data);
    return project ? await this.toProjectDetail(project) : null;
  }

  @Mutation({ input: MutationDeleteProjectInput, output: DeleteProjectResponseSchema })
  async deleteProject(@Input() data: { id: string }) {
    this.logger.info(`Deleting project with id ${data.id}`);
    await this.deleteProjectUseCase.execute(data.id);
    return { success: true };
  }

  @Mutation({ input: MutationLinkAgentInput, output: ProjectDetailResponseSchema })
  async linkAgent(@Input() data: LinkAgentInput) {
    const project = await this.linkAgentToProjectUseCase.execute(data);
    return this.toProjectDetail(project);
  }

  @Mutation({ input: MutationUnlinkAgentInput, output: ProjectDetailResponseSchema })
  async unlinkAgent(@Input() data: UnlinkAgentInput) {
    const project = await this.unlinkAgentFromProjectUseCase.execute(data);
    return this.toProjectDetail(project);
  }

  @Mutation({ input: MutationLinkAgencyInput, output: ProjectDetailResponseSchema })
  async linkAgency(@Input() data: LinkAgencyInput) {
    const project = await this.linkAgencyToProjectUseCase.execute(data);
    return this.toProjectDetail(project);
  }

  @Mutation({ input: MutationUnlinkAgencyInput, output: ProjectDetailResponseSchema })
  async unlinkAgency(@Input() data: UnlinkAgencyInput) {
    const project = await this.unlinkAgencyFromProjectUseCase.execute(data);
    return this.toProjectDetail(project);
  }

  @Mutation({ input: MutationAddConversationInput, output: ProjectDetailResponseSchema })
  async addConversation(@Input() data: AddConversationInput) {
    const project = await this.addConversationToProjectUseCase.execute(data);
    return this.toProjectDetail(project);
  }

  @Mutation({ input: MutationRemoveConversationInput, output: ProjectDetailResponseSchema })
  async removeConversation(@Input() data: RemoveConversationInput) {
    const project = await this.removeConversationFromProjectUseCase.execute(data);
    return this.toProjectDetail(project);
  }

  @Query({ input: BuildProjectSnapshotInputSchema, output: ProjectSnapshotV2Schema })
  async buildProjectSnapshot(@Input() data: { projectId: string }) {
    this.logger.info(`Building snapshot for project ${data.projectId}`);
    return this.buildProjectSnapshotUseCase.execute(data.projectId);
  }

  @Mutation({ input: ApplyProjectSnapshotInputSchema, output: ProjectDetailResponseSchema })
  async applyProjectSnapshot(@Input() data: { projectId: string; snapshot: unknown }) {
    this.logger.info(`Applying snapshot for project ${data.projectId}`);
    const project = await this.applyProjectSnapshotUseCase.execute(data.projectId, data.snapshot as never);
    return this.toProjectDetail(project);
  }

  @Query({ input: GetProjectSyncStateInputSchema, output: ProjectSyncStateResponseSchema })
  async getProjectSyncState(@Input() data: { projectId: string }) {
    const project = await this.projectRepository.findById(data.projectId);
    if (!project) {
      throw new NotFoundException(`Project not found: ${data.projectId}`);
    }

    return {
      projectId: project.id,
      remoteId: project.remoteId ?? null,
      remoteVersion: project.remoteVersion,
      syncEnabled: project.syncEnabled,
      lastSyncedAt: project.lastSyncedAt?.toISOString() ?? null,
      lastSyncStatus: project.lastSyncStatus,
      lastSyncError: project.lastSyncError ?? null,
      pendingSyncPush: project.pendingSyncPush ?? false,
    };
  }

  @Mutation({ input: LinkProjectToRemoteInputSchema, output: ProjectDetailResponseSchema })
  async linkProjectToRemote(@Input() data: { projectId: string; remoteId: string; remoteVersion?: number }) {
    this.logger.info(`Linking project ${data.projectId} to remote ${data.remoteId}`);
    const project = await this.linkProjectToRemoteUseCase.execute(data);
    return this.toProjectDetail(project);
  }

  @Mutation({ input: ImportRemoteProjectsInputSchema, output: ProjectListResponseSchema })
  async importRemoteProjects(
    @Input() remotes: Array<{
      id: string;
      name: string;
      emoji: string | null;
      description: string | null;
      visibility: string;
      inviteCode?: string | null;
      version: number;
      snapshot?: unknown;
    }>,
  ) {
    this.logger.info(`Importing ${remotes.length} remote projects`);
    const projects = await this.importRemoteProjectsUseCase.execute(remotes as never);
    return toProjectListResponse(projects);
  }

  @Mutation({ input: SaveRemoteProjectsInputSchema, output: ProjectListResponseSchema })
  async saveRemoteProjects(
    @Input() remotes: Array<{
      id: string;
      name: string;
      emoji: string | null;
      description: string | null;
      visibility: string;
      inviteCode?: string | null;
      version: number;
    }>,
  ) {
    this.logger.info(`Saving ${remotes.length} remote projects locally (legacy endpoint)`);
    const projects = await this.importRemoteProjectsUseCase.execute(remotes as never);
    return toProjectListResponse(projects);
  }

  @Query({
    input: QueryProjectByIdInput,
    output: z.array(z.object({ id: z.string(), name: z.string(), baseUrl: z.string(), needsApiKey: z.boolean() })),
  })
  async queryProjectProviders(@Input() data: { id: string }) {
    const project = await this.projectRepository.findById(data.id);
    if (!project?.linkedAgentIds?.length) return [];

    const agents = await Promise.all(project.linkedAgentIds.map((agentId) => this.agentRepository.findAgentById(agentId as never).catch(() => null)));

    const providerMap = new Map<string, { id: string; name: string; baseUrl: string; needsApiKey: boolean }>();
    for (const agent of agents) {
      const provider = agent?.model?.provider;
      if (provider && !providerMap.has(provider.id)) {
        providerMap.set(provider.id, { id: provider.id, name: provider.name, baseUrl: provider.baseUrl, needsApiKey: !provider.apiKey });
      }
    }

    return [...providerMap.values()];
  }

  @Query({
    input: QueryProjectByIdInput,
    output: z.array(z.object({ id: z.string(), name: z.string(), transport: z.string(), needsEnvSetup: z.boolean() })),
  })
  async queryProjectMcps(@Input() _data: { id: string }) {
    const mcps = await this.mcpRepository.findAll();
    return mcps.map((mcp) => ({
      id: mcp.id,
      name: mcp.name,
      transport: mcp.transport,
      needsEnvSetup: Boolean(mcp.envData && Object.values(mcp.envData).some((v) => !v)),
    }));
  }
}
