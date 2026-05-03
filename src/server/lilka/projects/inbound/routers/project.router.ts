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
  async queryProjects() {
    this.logger.info(`input={}`);
    try {
      const projects = await this.queryProjectsUseCase.execute();
      const result = this.projectFormatter.toListResponse(projects);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryProjectByIdInput,
    output: ProjectResponseDto.QueryProjectByIdOutput,
  })
  async queryProjectById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [queryResult, queryErr] = await this.queryProjectByIdUseCase.execute(data.id);
      if (queryErr) throw queryErr;
      if (!queryResult) {
        this.logger.info(`completed found=false`);
        return null;
      }
      const response = this.projectFormatter.toDetailResponse(queryResult.project, queryResult.conversationIds);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateProjectInput,
    output: ProjectResponseDto.MutationCreateProjectOutput,
  })
  async createProject(@Input() data: CreateProjectInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [project, createErr] = await this.domainErrorMapper.runMapped(() => this.createProjectUseCase.execute(data));
      if (createErr || !project) throw createErr || new Error('Failed to create project');
      const result = await this.toProjectDetail(project);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateProjectInput,
    output: ProjectResponseDto.MutationUpdateProjectOutput,
  })
  async updateProject(@Input() data: UpdateProjectInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const project = await this.domainErrorMapper.runMapped(() => this.updateProjectUseCase.execute(data));
      const result = project ? await this.toProjectDetail(project) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteProjectInput,
    output: ProjectResponseDto.MutationDeleteProjectOutput,
  })
  async deleteProject(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.domainErrorMapper.runMapped(() => this.deleteProjectUseCase.execute(data.id));
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationLinkAgentInput,
    output: ProjectResponseDto.MutationLinkAgentOutput,
  })
  async linkAgent(@Input() data: LinkAgentInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const project = await this.domainErrorMapper.runMapped(() => this.linkAgentToProjectUseCase.execute(data));
      const result = await this.toProjectDetail(project);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUnlinkAgentInput,
    output: ProjectResponseDto.MutationUnlinkAgentOutput,
  })
  async unlinkAgent(@Input() data: UnlinkAgentInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const project = await this.domainErrorMapper.runMapped(() => this.unlinkAgentFromProjectUseCase.execute(data));
      const result = await this.toProjectDetail(project);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationLinkAgencyInput,
    output: ProjectResponseDto.MutationLinkAgencyOutput,
  })
  async linkAgency(@Input() data: LinkAgencyInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const project = await this.domainErrorMapper.runMapped(() => this.linkAgencyToProjectUseCase.execute(data));
      const result = await this.toProjectDetail(project);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUnlinkAgencyInput,
    output: ProjectResponseDto.MutationUnlinkAgencyOutput,
  })
  async unlinkAgency(@Input() data: UnlinkAgencyInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const project = await this.domainErrorMapper.runMapped(() => this.unlinkAgencyFromProjectUseCase.execute(data));
      const result = await this.toProjectDetail(project);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationAddConversationInput,
    output: ProjectResponseDto.MutationAddConversationOutput,
  })
  async addConversation(@Input() data: AddConversationInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const project = await this.domainErrorMapper.runMapped(() => this.addConversationToProjectUseCase.execute(data));
      const result = await this.toProjectDetail(project);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationRemoveConversationInput,
    output: ProjectResponseDto.MutationRemoveConversationOutput,
  })
  async removeConversation(@Input() data: RemoveConversationInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const project = await this.domainErrorMapper.runMapped(() => this.removeConversationFromProjectUseCase.execute(data));
      const result = await this.toProjectDetail(project);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
