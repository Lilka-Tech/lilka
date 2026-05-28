import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type AddConversationInput,
  type CreateProjectInput,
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
  QueryProjectByIdInput,
  type RemoveConversationInput,
  type UnlinkAgencyInput,
  type UnlinkAgentInput,
  type UpdateProjectInput,
} from '@/server/lilka/projects/domain/dtos/project.dto';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectResponseDto } from '@/server/lilka/projects/inbound/response-dtos/project.response-dto';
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
import { ProjectFormatter } from '../formatters/project.formatter';

@Router({ alias: 'projectRouter' })
export class ProjectRouter {
  constructor(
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
    private readonly projectFormatter: ProjectFormatter,
  ) {
    this.logger.setContext(ProjectRouter.name);
  }

  private async toProjectDetail(project: ProjectEntity) {
    const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(project.id);
    if (queryErr) throw queryErr;
    return this.projectFormatter.toDetailResponse(project, queryResult?.conversationIds ?? []);
  }

  @Query({
    output: ProjectResponseDto.QueryProjectsOutput,
  })
  async queryProjects() {
    this.logger.info('Querying projects');
    const projects = await this.queryProjectsUseCase.execute();
    return this.projectFormatter.toListResponse(projects);
  }

  @Query({
    input: QueryProjectByIdInput,
    output: ProjectResponseDto.QueryProjectByIdOutput,
  })
  async queryProjectById(@Input() data: { id: string }) {
    this.logger.info(`Querying project with id ${data.id}`);
    const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(data.id);
    if (queryErr) throw queryErr;
    if (!queryResult) return null;
    return this.projectFormatter.toDetailResponse(queryResult.project, queryResult.conversationIds);
  }

  @Mutation({
    input: MutationCreateProjectInput,
    output: ProjectResponseDto.MutationCreateProjectOutput,
  })
  async createProject(@Input() data: CreateProjectInput) {
    this.logger.info(`Creating project with name ${data.name}`);

    const [project, createErr] = await this.createProjectUseCase.execute(data);
    if (createErr || !project) throw createErr || new Error('Failed to create project');

    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationUpdateProjectInput,
    output: ProjectResponseDto.MutationUpdateProjectOutput,
  })
  async updateProject(@Input() data: UpdateProjectInput) {
    this.logger.info(`Updating project with id ${data.id}`);

    const project = await this.updateProjectUseCase.execute(data);

    return project ? await this.toProjectDetail(project) : null;
  }

  @Mutation({
    input: MutationDeleteProjectInput,
    output: ProjectResponseDto.MutationDeleteProjectOutput,
  })
  async deleteProject(@Input() data: { id: string }) {
    this.logger.info(`Deleting project with id ${data.id}`);

    await this.deleteProjectUseCase.execute(data.id);

    return { success: true };
  }

  @Mutation({
    input: MutationLinkAgentInput,
    output: ProjectResponseDto.MutationLinkAgentOutput,
  })
  async linkAgent(@Input() data: LinkAgentInput) {
    this.logger.info(`Linking agent ${data.agentId} to project ${data.projectId}`);

    const project = await this.linkAgentToProjectUseCase.execute(data);

    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationUnlinkAgentInput,
    output: ProjectResponseDto.MutationUnlinkAgentOutput,
  })
  async unlinkAgent(@Input() data: UnlinkAgentInput) {
    this.logger.info(`Unlinking agent ${data.agentId} from project ${data.projectId}`);

    const project = await this.unlinkAgentFromProjectUseCase.execute(data);

    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationLinkAgencyInput,
    output: ProjectResponseDto.MutationLinkAgencyOutput,
  })
  async linkAgency(@Input() data: LinkAgencyInput) {
    this.logger.info(`Linking agency ${data.agencyId} to project ${data.projectId}`);

    const project = await this.linkAgencyToProjectUseCase.execute(data);

    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationUnlinkAgencyInput,
    output: ProjectResponseDto.MutationUnlinkAgencyOutput,
  })
  async unlinkAgency(@Input() data: UnlinkAgencyInput) {
    this.logger.info(`Unlinking agency ${data.agencyId} from project ${data.projectId}`);

    const project = await this.unlinkAgencyFromProjectUseCase.execute(data);

    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationAddConversationInput,
    output: ProjectResponseDto.MutationAddConversationOutput,
  })
  async addConversation(@Input() data: AddConversationInput) {
    this.logger.info(`Adding conversation ${data.conversationId} to project ${data.projectId}`);

    const project = await this.addConversationToProjectUseCase.execute(data);

    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationRemoveConversationInput,
    output: ProjectResponseDto.MutationRemoveConversationOutput,
  })
  async removeConversation(@Input() data: RemoveConversationInput) {
    this.logger.info(`Removing conversation ${data.conversationId} from project ${data.projectId}`);

    const project = await this.removeConversationFromProjectUseCase.execute(data);

    return this.toProjectDetail(project);
  }
}
