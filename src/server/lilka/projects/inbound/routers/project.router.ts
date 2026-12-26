import { access, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { ConflictException, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  type AddConversationInput,
  ApplyProjectSnapshotInputSchema,
  BuildProjectSnapshotInputSchema,
  CloneProjectGitOriginsInputSchema,
  CloneProjectGitOriginsResultSchema,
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
  type ProjectFolderCandidate,
  ProjectFolderCandidatesResponseSchema,
  ProjectGitOriginsResponseSchema,
  ProjectListResponseSchema,
  ProjectSyncStateResponseSchema,
  ProjectSystemOneConnectionResultSchema,
  QueryProjectByIdInput,
  type RemoveConversationInput,
  SyncProjectGitOriginsInputSchema,
  TestProjectSystemOneConnectionSchema,
  type UnlinkAgencyInput,
  type UnlinkAgentInput,
  UpdateProjectGitOriginsInputSchema,
  type UpdateProjectInput,
} from '@/server/lilka/projects/inbound/dtos/project.dto';
import { type ProjectListMetrics, toProjectDetailResponse, toProjectListResponse } from '@/server/lilka/projects/inbound/mappers/project-response.mapper';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { DesktopContextData } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { type ProjectSubproject, ProjectSubprojectSchema } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { GitWorkspaceKind } from '@/server/shared/helpers/git-workspace.helper';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { ProjectRepository } from '../../domain/repositories/project.repository';
import { ProjectConfigFileService } from '../../domain/services/project-config-file.service';
import { ProjectSystemOneConnectionService } from '../../domain/services/project-system-one-connection.service';
import { ProjectWorkspacePolicyService } from '../../domain/services/project-workspace-policy.service';
import { ProjectsCatalogFileService } from '../../domain/services/projects-catalog-file.service';
import { AddConversationToProjectUseCase } from '../../domain/use-cases/add-conversation-to-project.use-case';
import { ApplyProjectSnapshotUseCase } from '../../domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '../../domain/use-cases/build-project-snapshot.use-case';
import { CloneLocalProjectUseCase } from '../../domain/use-cases/clone-local-project.use-case';
import { CloneProjectGitOriginsUseCase } from '../../domain/use-cases/clone-project-git-origins.use-case';
import { CreateProjectUseCase } from '../../domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '../../domain/use-cases/delete-project.use-case';
import { ImportRemoteProjectsUseCase } from '../../domain/use-cases/import-remote-projects.use-case';
import { LinkAgencyToProjectUseCase } from '../../domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '../../domain/use-cases/link-agent-to-project.use-case';
import { LinkProjectToRemoteUseCase } from '../../domain/use-cases/link-project-to-remote.use-case';
import { QueryProjectByIdUseCase } from '../../domain/use-cases/query-project-by-id.use-case';
import { QueryProjectMcpsUseCase } from '../../domain/use-cases/query-project-mcps.use-case';
import { QueryProjectProvidersUseCase } from '../../domain/use-cases/query-project-providers.use-case';
import { QueryProjectsUseCase } from '../../domain/use-cases/query-projects.use-case';
import { RemoveConversationFromProjectUseCase } from '../../domain/use-cases/remove-conversation-from-project.use-case';
import { SyncProjectGitOriginsUseCase } from '../../domain/use-cases/sync-project-git-origins.use-case';
import { UnlinkAgencyFromProjectUseCase } from '../../domain/use-cases/unlink-agency-from-project.use-case';
import { UnlinkAgentFromProjectUseCase } from '../../domain/use-cases/unlink-agent-from-project.use-case';
import { UpdateProjectUseCase } from '../../domain/use-cases/update-project.use-case';
import { UpdateProjectGitOriginsUseCase } from '../../domain/use-cases/update-project-git-origins.use-case';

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
    private readonly queryProjectProvidersUseCase: QueryProjectProvidersUseCase,
    private readonly queryProjectMcpsUseCase: QueryProjectMcpsUseCase,
    private readonly projectWorkspacePolicy: ProjectWorkspacePolicyService,
    private readonly syncProjectGitOriginsUseCase: SyncProjectGitOriginsUseCase,
    private readonly updateProjectGitOriginsUseCase: UpdateProjectGitOriginsUseCase,
    private readonly cloneProjectGitOriginsUseCase: CloneProjectGitOriginsUseCase,
    private readonly projectSystemOneConnection: ProjectSystemOneConnectionService,
    private readonly cloneLocalProject: CloneLocalProjectUseCase,
    private readonly projectConfig: ProjectConfigFileService,
    private readonly projectsCatalog: ProjectsCatalogFileService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {
    this.logger.setContext(ProjectRouter.name);
  }

  private async toProjectDetail(project: ProjectEntity, requestedConversationIds?: string[]) {
    let conversationIds = requestedConversationIds;
    if (conversationIds === undefined) {
      const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(project.id);
      if (queryErr) throw queryErr;
      conversationIds = queryResult?.conversationIds ?? [];
    }
    const workspace = await this.inspectWorkspace(project);
    return toProjectDetailResponse(project, conversationIds, workspace);
  }

  private async inspectWorkspace(project: ProjectEntity) {
    if (!project.localFolderPath) return undefined;
    try {
      return await this.projectWorkspacePolicy.validate(project.localFolderPath);
    } catch (error) {
      this.logger.warn(`Could not inspect project workspace ${project.id}: ${error instanceof Error ? error.message : String(error)}`);
      return { root: project.localFolderPath, kind: GitWorkspaceKind.Unconfigured, repositories: [] };
    }
  }

  private parseTimestampIso(value: unknown): string | null {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
    if (typeof value === 'string') {
      const normalized = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
      const parsed = Date.parse(normalized);
      return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
    }
    return null;
  }

  private maxTimestampIso(...candidates: Array<string | null | undefined>): string | null {
    let bestMs = -1;
    let bestIso: string | null = null;
    for (const candidate of candidates) {
      if (!candidate) continue;
      const ms = Date.parse(candidate);
      if (Number.isFinite(ms) && ms > bestMs) {
        bestMs = ms;
        bestIso = new Date(ms).toISOString();
      }
    }
    return bestIso;
  }

  private async loadProjectMetrics(projects: ProjectEntity[]): Promise<Map<string, ProjectListMetrics>> {
    const metrics = new Map<string, ProjectListMetrics>();
    if (!this.dataSource || projects.length === 0) return metrics;

    const lineIdsByProject = new Map<string, Set<string>>();
    for (const project of projects) {
      const linked = project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : []);
      lineIdsByProject.set(project.id, new Set(linked));
    }

    const tasksCountByProject = new Map<string, number>();
    const lastTaskByProject = new Map<string, string>();
    const lastConversationByProject = new Map<string, string>();

    const queries: Promise<void>[] = [];

    if (this.dataSource.hasMetadata(AgencyEntity)) {
      queries.push(
        this.dataSource
          .getRepository(AgencyEntity)
          .createQueryBuilder('agency')
          .select('agency.id', 'id')
          .addSelect('agency.projectId', 'projectId')
          .where('agency.projectId IS NOT NULL')
          .getRawMany<{ id: string; projectId: string }>()
          .then((rows) => {
            for (const row of rows) {
              if (!row.projectId || !row.id) continue;
              const set = lineIdsByProject.get(row.projectId);
              if (set) set.add(row.id);
            }
          })
          .catch(() => undefined),
      );
    }

    if (this.dataSource.hasMetadata(TaskEntity)) {
      queries.push(
        this.dataSource
          .getRepository(TaskEntity)
          .createQueryBuilder('task')
          .leftJoin('task.agency', 'agency')
          .select('COALESCE(task.projectId, agency.projectId)', 'projectId')
          .addSelect('COUNT(*)', 'count')
          .addSelect('MAX(task.updatedAt)', 'lastAt')
          .where('task.archivedAt IS NULL')
          .andWhere('COALESCE(task.projectId, agency.projectId) IS NOT NULL')
          .groupBy('COALESCE(task.projectId, agency.projectId)')
          .getRawMany<{ projectId: string; count: string | number; lastAt: string | Date | null }>()
          .then((rows) => {
            for (const row of rows) {
              if (typeof row.projectId !== 'string' || !row.projectId.trim()) continue;
              tasksCountByProject.set(row.projectId, Number(row.count) || 0);
              const iso = this.parseTimestampIso(row.lastAt);
              if (iso) lastTaskByProject.set(row.projectId, iso);
            }
          })
          .catch(() => undefined),
      );
    }

    if (this.dataSource.hasMetadata(ConversationEntity)) {
      queries.push(
        this.dataSource
          .getRepository(ConversationEntity)
          .createQueryBuilder('conversation')
          .select('conversation.projectId', 'projectId')
          .addSelect('MAX(conversation.updatedAt)', 'lastAt')
          .where('conversation.projectId IS NOT NULL')
          .andWhere('(conversation.archived = :archived OR conversation.archived IS NULL)', { archived: false })
          .andWhere('(conversation.parentConversationId IS NULL OR conversation.isSubagent = :isSubagent)', { isSubagent: false })
          .groupBy('conversation.projectId')
          .getRawMany<{ projectId: string; lastAt: string | Date | null }>()
          .then((rows) => {
            for (const row of rows) {
              if (typeof row.projectId !== 'string' || !row.projectId.trim()) continue;
              const iso = this.parseTimestampIso(row.lastAt);
              if (iso) lastConversationByProject.set(row.projectId, iso);
            }
          })
          .catch(() => undefined),
      );
    }

    await Promise.all(queries);

    for (const project of projects) {
      metrics.set(project.id, {
        linesCount: lineIdsByProject.get(project.id)?.size ?? 0,
        tasksCount: tasksCountByProject.get(project.id) ?? 0,
        lastActivityAt: this.maxTimestampIso(project.updatedAt.toISOString(), lastConversationByProject.get(project.id), lastTaskByProject.get(project.id)),
      });
    }

    return metrics;
  }

  private async toProjectList(projects: ProjectEntity[]) {
    // The project index is metadata-only. Recursively inspecting every local
    // workspace here made one large repository container block the complete
    // Projects, Cowork and Harness navigation surfaces.
    const metrics = await this.loadProjectMetrics(projects);
    return toProjectListResponse(projects, undefined, metrics);
  }

  @Query({ output: ProjectListResponseSchema })
  async queryProjects() {
    this.logger.info('input={}');
    const projects = await this.queryProjectsUseCase.execute();
    this.logger.debug(`completed count=${projects.length}`);
    return this.toProjectList(projects);
  }

  @Query({ input: QueryProjectByIdInput, output: ProjectDetailResponseSchema.nullable() })
  async queryProjectById(@Input() data: { id: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(data.id);
    if (queryErr) throw queryErr;
    if (!queryResult) return null;
    return this.toProjectDetail(queryResult.project, queryResult.conversationIds);
  }

  @Query({ input: z.object({ id: z.string() }), output: ProjectFolderCandidatesResponseSchema })
  async listProjectFolderCandidates(@Input() data: { id: string }): Promise<ProjectFolderCandidate[]> {
    const project = await this.projectRepository.findById(data.id);
    if (!project) throw new NotFoundException(`Project not found: ${data.id}`);
    const root = project.localFolderPath?.trim();
    if (!root) return [];
    const excluded = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.turbo', 'target', 'vendor', '.cache']);
    const controlPath = project.harnessRepositoryPath?.trim() || null;
    const registered = new Set((await this.projectConfig.readSubprojects(project).catch(() => [])).map((subproject) => subproject.path));
    const candidates: ProjectFolderCandidate[] = [];
    const visit = async (directory: string, depth: number): Promise<void> => {
      if (depth > 2 || candidates.length >= 200) return;
      const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
        if (!entry.isDirectory() || excluded.has(entry.name)) continue;
        const absolutePath = join(directory, entry.name);
        if (entry.name.startsWith('.') && entry.name !== '.agents') continue;
        const hasDotAgents = await access(join(absolutePath, '.agents'))
          .then(() => true)
          .catch(() => false);
        if (entry.name !== '.agents') {
          const relativePath = relative(root, absolutePath);
          candidates.push({
            name: entry.name,
            relativePath,
            absolutePath,
            hasDotAgents,
            isRegisteredSubproject: registered.has(relativePath),
            isControlFolder: controlPath === absolutePath,
          });
        }
        await visit(absolutePath, depth + 1);
      }
    };
    await visit(root, 0);
    return candidates;
  }

  @Query({
    output: z.object({
      version: z.literal(1),
      projects: z.array(z.object({ id: z.string().optional(), name: z.string(), path: z.string(), subprojects: z.array(z.string()) })),
    }),
  })
  readProjectsCatalog() {
    return this.projectsCatalog.read();
  }

  @Query({ input: z.object({ projectId: z.uuid() }), output: z.array(ProjectSubprojectSchema) })
  async listSubprojects(@Input() data: { projectId: string }): Promise<ProjectSubproject[]> {
    const project = await this.projectRepository.findById(data.projectId);
    if (!project) throw new NotFoundException(`Project not found: ${data.projectId}`);
    return this.projectConfig.readSubprojects(project);
  }

  @Mutation({
    input: z.object({ projectId: z.uuid(), subprojects: z.array(ProjectSubprojectSchema) }),
    output: z.array(ProjectSubprojectSchema),
  })
  async setSubprojects(@Input() data: { projectId: string; subprojects: ProjectSubproject[] }): Promise<ProjectSubproject[]> {
    const project = await this.projectRepository.findById(data.projectId);
    if (!project) throw new NotFoundException(`Project not found: ${data.projectId}`);
    return this.projectConfig.writeSubprojects(project, data.subprojects);
  }

  @Mutation({ input: MutationCreateProjectInput, output: ProjectDetailResponseSchema })
  async createProject(@Input() data: CreateProjectInput, @Ctx() ctx: DesktopContextData) {
    if (!ctx?.userId) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'AUTHENTICATION_REQUIRED' });
    this.logger.info(`Creating project with name ${data.name}`);
    const [project, createErr] = await this.createProjectUseCase.execute(data, ctx.userId);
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
    try {
      await this.deleteProjectUseCase.execute(data.id);
      return { success: true };
    } catch (error) {
      if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
      throw error;
    }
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

  @Mutation({ input: BuildProjectSnapshotInputSchema, output: ProjectDetailResponseSchema })
  async cloneLocalProjectSnapshot(@Input() data: { projectId: string }, @Ctx() ctx: DesktopContextData) {
    return this.toProjectDetail(await this.cloneLocalProject.execute(data.projectId, ctx?.userId));
  }

  @Query({ input: BuildProjectSnapshotInputSchema, output: ProjectSnapshotSchema })
  async buildProjectSnapshot(@Input() data: { projectId: string }) {
    this.logger.info(`Building snapshot for project ${data.projectId}`);
    return this.buildProjectSnapshotUseCase.execute(data.projectId);
  }

  @Mutation({ input: ApplyProjectSnapshotInputSchema, output: ProjectDetailResponseSchema })
  async applyProjectSnapshot(@Input() data: { projectId: string; snapshot: unknown; acpBindings?: Record<string, string> }) {
    this.logger.info(`Applying snapshot for project ${data.projectId}`);
    const project = await this.applyProjectSnapshotUseCase.execute(data.projectId, data.snapshot as never, {
      acpBindings: data.acpBindings,
    });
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
      ownerId: string;
      inviteCode?: string | null;
      version: number;
      snapshot?: unknown;
    }>,
  ) {
    this.logger.info(`Importing ${remotes.length} remote projects`);
    const projects = await this.importRemoteProjectsUseCase.execute(remotes as never);
    return this.toProjectList(projects);
  }

  @Query({
    input: QueryProjectByIdInput,
    output: z.array(z.object({ id: z.string(), name: z.string(), baseUrl: z.string(), needsApiKey: z.boolean() })),
  })
  async queryProjectProviders(@Input() data: { id: string }) {
    return this.queryProjectProvidersUseCase.execute(data.id);
  }

  @Query({
    input: QueryProjectByIdInput,
    output: z.array(z.object({ id: z.string(), name: z.string(), transport: z.string(), needsEnvSetup: z.boolean() })),
  })
  async queryProjectMcps(@Input() _data: { id: string }) {
    return this.queryProjectMcpsUseCase.execute(_data.id);
  }

  @Mutation({ input: SyncProjectGitOriginsInputSchema, output: ProjectGitOriginsResponseSchema })
  async syncProjectGitOrigins(@Input() data: { projectId: string }) {
    this.logger.info(`Syncing git origins for project ${data.projectId}`);
    return this.syncProjectGitOriginsUseCase.execute(data.projectId);
  }

  @Mutation({ input: UpdateProjectGitOriginsInputSchema, output: ProjectGitOriginsResponseSchema })
  async updateProjectGitOrigins(
    @Input() data: { projectId: string; add?: Array<{ name: string; remoteUrl: string; defaultBranch?: string | null }>; removeRefs?: string[] },
  ) {
    this.logger.info(`Updating git origins for project ${data.projectId}`);
    return this.updateProjectGitOriginsUseCase.execute(data);
  }

  @Mutation({ input: CloneProjectGitOriginsInputSchema, output: CloneProjectGitOriginsResultSchema })
  async cloneProjectGitOrigins(@Input() data: { projectId: string; parentPath: string; originRefs?: string[]; setWorkspace?: boolean }) {
    this.logger.info(`Cloning git origins for project ${data.projectId}`);
    return this.cloneProjectGitOriginsUseCase.execute(data);
  }

  @Mutation({ input: TestProjectSystemOneConnectionSchema, output: ProjectSystemOneConnectionResultSchema })
  async testProjectSystemOneConnection(@Input() data: z.infer<typeof TestProjectSystemOneConnectionSchema>) {
    return this.projectSystemOneConnection.test(data.projectId, data.settings);
  }
}
