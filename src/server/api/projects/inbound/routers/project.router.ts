import { ForbiddenException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { GetOrCreateUserUseCase } from '../../../users/domain/use-cases/get-or-create-user.use-case';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import type { ProjectEntity } from '../../domain/entities/project.entity';
import { CreateProjectUseCase } from '../../domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '../../domain/use-cases/delete-project.use-case';
import { JoinProjectByInviteUseCase } from '../../domain/use-cases/join-project-by-invite.use-case';
import { ListMyProjectsUseCase } from '../../domain/use-cases/list-my-projects.use-case';
import { SyncProjectUseCase } from '../../domain/use-cases/sync-project.use-case';
import {
  type CreateProjectInput,
  CreateProjectInputSchema,
  type JoinByInviteInput,
  JoinByInviteInputSchema,
  ProjectOutputSchema,
  type SyncProjectInput,
  SyncProjectInputSchema,
  SyncResultSchema,
} from '../dtos/project.dto';

function toOutput(p: ProjectEntity) {
  return {
    id: p.id,
    name: p.name,
    emoji: p.emoji,
    description: p.description,
    visibility: p.visibility,
    ownerId: p.ownerId,
    inviteCode: p.inviteCode,
    snapshot: p.snapshot,
    version: p.version,
    createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : String(p.createdAt),
    updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : String(p.updatedAt),
  };
}

@Router()
export class ProjectRouter {
  constructor(
    @InjectPinoLogger(ProjectRouter.name)
    private readonly logger: PinoLogger,
    private readonly createProjectUseCase: CreateProjectUseCase,
    private readonly listMyProjectsUseCase: ListMyProjectsUseCase,
    private readonly deleteProjectUseCase: DeleteProjectUseCase,
    private readonly joinByInviteUseCase: JoinProjectByInviteUseCase,
    private readonly syncProjectUseCase: SyncProjectUseCase,
    private readonly getOrCreateUserUseCase: GetOrCreateUserUseCase,
  ) {}

  @Mutation({ input: CreateProjectInputSchema, output: ProjectOutputSchema })
  async createProject(@Ctx() ctx: MarketplaceContextData, @Input() input: CreateProjectInput) {
    this.logger.info(`Creating project name="${input.name}"`);
    const userId = await this.requireUserId(ctx);
    const project = await this.createProjectUseCase.execute(userId, input);
    return toOutput(project);
  }

  @Query({ output: ProjectOutputSchema.array() })
  async listMyProjects(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Listing my projects');
    const userId = await this.requireUserId(ctx);
    const projects = await this.listMyProjectsUseCase.execute(userId);
    return projects.map(toOutput);
  }

  @Mutation({ input: z.string(), output: z.object({ success: z.boolean() }) })
  async deleteProject(@Ctx() ctx: MarketplaceContextData, @Input() id: string) {
    this.logger.info(`Deleting project id=${id}`);
    const userId = await this.requireUserId(ctx);
    await this.deleteProjectUseCase.execute(userId, id);
    return { success: true };
  }

  @Mutation({ input: JoinByInviteInputSchema, output: ProjectOutputSchema })
  async joinByInvite(@Ctx() ctx: MarketplaceContextData, @Input() input: JoinByInviteInput) {
    this.logger.info('Joining project by invite');
    const userId = await this.requireUserId(ctx);
    const project = await this.joinByInviteUseCase.execute(userId, input.inviteCode);
    return toOutput(project);
  }

  @Mutation({ input: SyncProjectInputSchema, output: SyncResultSchema })
  async syncProject(@Ctx() ctx: MarketplaceContextData, @Input() input: SyncProjectInput) {
    this.logger.info(`Syncing project id=${input.id}`);
    const userId = await this.requireUserId(ctx);
    return this.syncProjectUseCase.execute(userId, input);
  }

  private async requireUserId(ctx: MarketplaceContextData): Promise<string> {
    if (!ctx.externalIdentity) throw new ForbiddenException('Authentication required');
    const user = await this.getOrCreateUserUseCase.execute(ctx.externalIdentity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return user.id;
  }
}
