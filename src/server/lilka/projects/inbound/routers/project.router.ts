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
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { HandleTRPCRoute } from '../../../../shared/helpers/handle-trpc-route.decorator';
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
    private readonly domainErrorMapper: DomainErrorMapper,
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
  @HandleTRPCRoute()
  async queryProjects() {
    const projects = await this.queryProjectsUseCase.execute();
    return this.projectFormatter.toListResponse(projects);
  }

  @Query({
    input: QueryProjectByIdInput,
    output: ProjectResponseDto.QueryProjectByIdOutput,
  })
  @HandleTRPCRoute()
  async queryProjectById(@Input() data: { id: string }) {
    const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(data.id);
    if (queryErr) throw queryErr;
    if (!queryResult) return null;
    return this.projectFormatter.toDetailResponse(queryResult.project, queryResult.conversationIds);
  }

  @Mutation({
    input: MutationCreateProjectInput,
    output: ProjectResponseDto.MutationCreateProjectOutput,
  })
  @HandleTRPCRoute()
  async createProject(@Input() data: CreateProjectInput) {
    const [project, createErr] = await this.domainErrorMapper.runMapped(() => this.createProjectUseCase.execute(data));
    if (createErr || !project) throw createErr || new Error('Failed to create project');
    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationUpdateProjectInput,
    output: ProjectResponseDto.MutationUpdateProjectOutput,
  })
  @HandleTRPCRoute()
  async updateProject(@Input() data: UpdateProjectInput) {
    const project = await this.domainErrorMapper.runMapped(() => this.updateProjectUseCase.execute(data));
    return project ? await this.toProjectDetail(project) : null;
  }

  @Mutation({
    input: MutationDeleteProjectInput,
    output: ProjectResponseDto.MutationDeleteProjectOutput,
  })
  @HandleTRPCRoute()
  async deleteProject(@Input() data: { id: string }) {
    await this.domainErrorMapper.runMapped(() => this.deleteProjectUseCase.execute(data.id));
    return { success: true };
  }

  @Mutation({
    input: MutationLinkAgentInput,
    output: ProjectResponseDto.MutationLinkAgentOutput,
  })
  @HandleTRPCRoute()
  async linkAgent(@Input() data: LinkAgentInput) {
    const project = await this.domainErrorMapper.runMapped(() => this.linkAgentToProjectUseCase.execute(data));
    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationUnlinkAgentInput,
    output: ProjectResponseDto.MutationUnlinkAgentOutput,
  })
  @HandleTRPCRoute()
  async unlinkAgent(@Input() data: UnlinkAgentInput) {
    const project = await this.domainErrorMapper.runMapped(() => this.unlinkAgentFromProjectUseCase.execute(data));
    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationLinkAgencyInput,
    output: ProjectResponseDto.MutationLinkAgencyOutput,
  })
  @HandleTRPCRoute()
  async linkAgency(@Input() data: LinkAgencyInput) {
    const project = await this.domainErrorMapper.runMapped(() => this.linkAgencyToProjectUseCase.execute(data));
    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationUnlinkAgencyInput,
    output: ProjectResponseDto.MutationUnlinkAgencyOutput,
  })
  @HandleTRPCRoute()
  async unlinkAgency(@Input() data: UnlinkAgencyInput) {
    const project = await this.domainErrorMapper.runMapped(() => this.unlinkAgencyFromProjectUseCase.execute(data));
    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationAddConversationInput,
    output: ProjectResponseDto.MutationAddConversationOutput,
  })
  @HandleTRPCRoute()
  async addConversation(@Input() data: AddConversationInput) {
    const project = await this.domainErrorMapper.runMapped(() => this.addConversationToProjectUseCase.execute(data));
    return this.toProjectDetail(project);
  }

  @Mutation({
    input: MutationRemoveConversationInput,
    output: ProjectResponseDto.MutationRemoveConversationOutput,
  })
  @HandleTRPCRoute()
  async removeConversation(@Input() data: RemoveConversationInput) {
    const project = await this.domainErrorMapper.runMapped(() => this.removeConversationFromProjectUseCase.execute(data));
    return this.toProjectDetail(project);
  }
}
