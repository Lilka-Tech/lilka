import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  type AddConversationInput,
  type CreateProjectInput,
  DeleteProjectResponseSchema,
  type LinkAgencyInput,
  type LinkAgentInput,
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
  QueryProjectByIdInput,
  type RemoveConversationInput,
  SaveRemoteProjectsInputSchema,
  type UnlinkAgencyInput,
  type UnlinkAgentInput,
  type UpdateProjectInput,
} from '@/server/lilka/projects/inbound/dtos/project.dto';
import { toProjectDetailResponse, toProjectListResponse } from '@/server/lilka/projects/inbound/mappers/project-response.mapper';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { ProjectRepository } from '../../domain/repositories/project.repository';
import { AddConversationToProjectUseCase } from '../../domain/use-cases/add-conversation-to-project.use-case';
import { CreateProjectUseCase } from '../../domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '../../domain/use-cases/delete-project.use-case';
import { LinkAgencyToProjectUseCase } from '../../domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '../../domain/use-cases/link-agent-to-project.use-case';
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

  @Mutation({ input: SaveRemoteProjectsInputSchema, output: ProjectListResponseSchema })
  async saveRemoteProjects(
    @Input() remotes: Array<{
      id: string;
      name: string;
      emoji: string | null;
      description: string | null;
      visibility: ProjectVisibility;
      inviteCode?: string | null;
      version: number;
    }>,
  ) {
    this.logger.info(`Saving ${remotes.length} remote projects locally`);

    const locals = await this.projectRepository.findAll();
    const localByRemoteId = new Map(locals.filter((p) => p.remoteId).map((p) => [p.remoteId, p]));

    for (const remote of remotes) {
      const existing = localByRemoteId.get(remote.id);
      if (existing) {
        await this.projectRepository.update(existing.id, {
          name: remote.name,
          emoji: remote.emoji,
          description: remote.description,
          visibility: remote.visibility,
          remoteVersion: remote.version,
        });
      } else {
        await this.projectRepository.create({
          name: remote.name,
          emoji: remote.emoji,
          description: remote.description,
          visibility: remote.visibility,
          inviteCode: remote.inviteCode ?? null,
          remoteId: remote.id,
          remoteVersion: remote.version,
        });
      }
    }

    const updated = await this.projectRepository.findAll();
    return toProjectListResponse(updated);
  }
}
