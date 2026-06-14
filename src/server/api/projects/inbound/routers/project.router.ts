import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentApiUserContract } from '@/server/api/users/domain/contracts/current-api-user.contract';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { CreateProjectUseCase } from '../../domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '../../domain/use-cases/delete-project.use-case';
import { JoinProjectByInviteUseCase } from '../../domain/use-cases/join-project-by-invite.use-case';
import { ListMyProjectsUseCase } from '../../domain/use-cases/list-my-projects.use-case';
import { QueryProjectByIdUseCase } from '../../domain/use-cases/query-project-by-id.use-case';
import { SyncProjectUseCase } from '../../domain/use-cases/sync-project.use-case';
import {
  type CreateProjectInput,
  CreateProjectInputSchema,
  type DeleteProjectInput,
  DeleteProjectInputSchema,
  type JoinByInviteInput,
  JoinByInviteInputSchema,
  MutationSuccessResponseSchema,
  ProjectOutputSchema,
  type QueryProjectByIdInput,
  QueryProjectByIdInputSchema,
  type SyncProjectInput,
  SyncProjectInputSchema,
  SyncResultSchema,
} from '../dtos/project.dto';
import { toMutationSuccessOutput, toProjectListOutput, toProjectOutput } from '../formatters/project-response.formatter';
import { toCreateProjectCommand, toSyncProjectCommand } from '../mappers/project-command.mapper';

@Router()
export class ProjectRouter {
  constructor(
    @InjectPinoLogger(ProjectRouter.name)
    private readonly logger: PinoLogger,
    private readonly createProjectUseCase: CreateProjectUseCase,
    private readonly listMyProjectsUseCase: ListMyProjectsUseCase,
    private readonly queryProjectByIdUseCase: QueryProjectByIdUseCase,
    private readonly deleteProjectUseCase: DeleteProjectUseCase,
    private readonly joinByInviteUseCase: JoinProjectByInviteUseCase,
    private readonly syncProjectUseCase: SyncProjectUseCase,
    private readonly currentApiUser: CurrentApiUserContract,
  ) {}

  @Mutation({ input: CreateProjectInputSchema, output: ProjectOutputSchema })
  async createProject(@Ctx() ctx: MarketplaceContextData, @Input() input: CreateProjectInput) {
    this.logger.info(`Creating project name="${input.name}"`);
    const userId = await this.currentApiUser.requireUserId(ctx);
    const project = await this.createProjectUseCase.execute(userId, toCreateProjectCommand(input));
    return toProjectOutput(project);
  }

  @Query({ output: ProjectOutputSchema.array() })
  async listMyProjects(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Listing my projects');
    const userId = await this.currentApiUser.requireUserId(ctx);
    const projects = await this.listMyProjectsUseCase.execute(userId);
    return toProjectListOutput(projects);
  }

  @Query({ input: QueryProjectByIdInputSchema, output: ProjectOutputSchema })
  async queryProjectById(@Ctx() ctx: MarketplaceContextData, @Input() id: QueryProjectByIdInput) {
    this.logger.info(`Querying project id=${id}`);
    const userId = await this.currentApiUser.requireUserId(ctx);
    const project = await this.queryProjectByIdUseCase.execute(userId, id);
    return toProjectOutput(project);
  }

  @Mutation({ input: DeleteProjectInputSchema, output: MutationSuccessResponseSchema })
  async deleteProject(@Ctx() ctx: MarketplaceContextData, @Input() id: DeleteProjectInput) {
    this.logger.info(`Deleting project id=${id}`);
    const userId = await this.currentApiUser.requireUserId(ctx);
    await this.deleteProjectUseCase.execute(userId, id);
    return toMutationSuccessOutput();
  }

  @Mutation({ input: JoinByInviteInputSchema, output: ProjectOutputSchema })
  async joinByInvite(@Ctx() ctx: MarketplaceContextData, @Input() input: JoinByInviteInput) {
    this.logger.info('Joining project by invite');
    const userId = await this.currentApiUser.requireUserId(ctx);
    const project = await this.joinByInviteUseCase.execute(userId, input.inviteCode);
    return toProjectOutput(project);
  }

  @Mutation({ input: SyncProjectInputSchema, output: SyncResultSchema })
  async syncProject(@Ctx() ctx: MarketplaceContextData, @Input() input: SyncProjectInput) {
    this.logger.info(`Syncing project id=${input.id}`);
    const userId = await this.currentApiUser.requireUserId(ctx);
    return this.syncProjectUseCase.execute(userId, toSyncProjectCommand(input));
  }
}
