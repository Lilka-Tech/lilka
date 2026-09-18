import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import { CurrentApiUserContract } from '@/server/api/users/domain/contracts/current-api-user.contract';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { ProjectMembershipService } from '../../domain/services/project-membership.service';
import { CreateProjectUseCase } from '../../domain/use-cases/create-project.use-case';
import { CreateProjectInviteUseCase } from '../../domain/use-cases/create-project-invite.use-case';
import { DeleteProjectUseCase } from '../../domain/use-cases/delete-project.use-case';
import { JoinProjectByInviteUseCase } from '../../domain/use-cases/join-project-by-invite.use-case';
import { ListMyProjectsUseCase } from '../../domain/use-cases/list-my-projects.use-case';
import { ListProjectInvitesUseCase } from '../../domain/use-cases/list-project-invites.use-case';
import { ListProjectMembersUseCase } from '../../domain/use-cases/list-project-members.use-case';
import { ManageProjectMemberUseCase } from '../../domain/use-cases/manage-project-member.use-case';
import { QueryProjectByIdUseCase } from '../../domain/use-cases/query-project-by-id.use-case';
import { RevokeProjectInviteUseCase } from '../../domain/use-cases/revoke-project-invite.use-case';
import { RotateProjectInviteUseCase } from '../../domain/use-cases/rotate-project-invite.use-case';
import { SyncProjectUseCase } from '../../domain/use-cases/sync-project.use-case';
import {
  CreatedProjectInviteOutputSchema,
  type CreateProjectInput,
  CreateProjectInputSchema,
  type DeleteProjectInput,
  DeleteProjectInputSchema,
  type JoinByInviteInput,
  JoinByInviteInputSchema,
  type ManageProjectMemberInput,
  ManageProjectMemberInputSchema,
  MutationSuccessResponseSchema,
  type ProjectIdInput,
  ProjectIdInputSchema,
  ProjectInviteOutputSchema,
  ProjectMemberOutputSchema,
  ProjectOutputSchema,
  type QueryProjectByIdInput,
  QueryProjectByIdInputSchema,
  type RemoveProjectMemberInput,
  RemoveProjectMemberInputSchema,
  type RevokeProjectInviteInput,
  RevokeProjectInviteInputSchema,
  type RotateProjectInviteInput,
  RotateProjectInviteInputSchema,
  type SyncProjectInput,
  SyncProjectInputSchema,
  SyncResultSchema,
} from '../dtos/project.dto';
import { toMutationSuccessOutput, toProjectInviteOutput, toProjectListOutput, toProjectOutput } from '../formatters/project-response.formatter';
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
    private readonly createProjectInviteUseCase: CreateProjectInviteUseCase,
    private readonly revokeProjectInviteUseCase: RevokeProjectInviteUseCase,
    private readonly listProjectMembersUseCase: ListProjectMembersUseCase,
    private readonly listProjectInvitesUseCase: ListProjectInvitesUseCase,
    private readonly manageProjectMemberUseCase: ManageProjectMemberUseCase,
    private readonly rotateProjectInviteUseCase: RotateProjectInviteUseCase,
    private readonly currentApiUser: CurrentApiUserContract,
    private readonly currentTenant: CurrentTenantContract,
    private readonly membership: ProjectMembershipService,
  ) {}

  @Mutation({ input: CreateProjectInputSchema, output: ProjectOutputSchema })
  async createProject(@Ctx() ctx: MarketplaceContextData, @Input() input: CreateProjectInput) {
    this.logger.info(`Creating project name="${input.name}"`);
    const { userId, tenantId } = await this.currentTenant.require(ctx, 'resources:write');
    const project = await this.createProjectUseCase.execute(userId, toCreateProjectCommand(input), tenantId);
    return toProjectOutput(project);
  }

  @Query({ output: ProjectOutputSchema.array() })
  async listMyProjects(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Listing my projects');
    const { userId } = await this.currentTenant.require(ctx, 'resources:read');
    const projects = await this.listMyProjectsUseCase.execute(userId);
    return toProjectListOutput(projects);
  }

  @Query({ input: QueryProjectByIdInputSchema, output: ProjectOutputSchema })
  async queryProjectById(@Ctx() ctx: MarketplaceContextData, @Input() id: QueryProjectByIdInput) {
    this.logger.info(`Querying project id=${id}`);
    const { userId } = await this.currentTenant.require(ctx, 'resources:read');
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
    const project = await this.joinByInviteUseCase.execute(userId, input.token);
    return toProjectOutput(project);
  }

  @Mutation({ input: ProjectIdInputSchema, output: CreatedProjectInviteOutputSchema })
  async createProjectInvite(@Ctx() ctx: MarketplaceContextData, @Input() projectId: ProjectIdInput) {
    const userId = await this.currentApiUser.requireUserId(ctx);
    await this.membership.require(userId, projectId, 'members:manage');
    const { invite, token } = await this.createProjectInviteUseCase.execute(userId, projectId);
    return { ...toProjectInviteOutput(invite), token };
  }

  @Query({ input: ProjectIdInputSchema, output: ProjectInviteOutputSchema.array() })
  async listProjectInvites(@Ctx() ctx: MarketplaceContextData, @Input() projectId: ProjectIdInput) {
    const userId = await this.currentApiUser.requireUserId(ctx);
    const invites = await this.listProjectInvitesUseCase.execute(userId, projectId);
    return invites.map(toProjectInviteOutput);
  }

  @Mutation({ input: RevokeProjectInviteInputSchema, output: MutationSuccessResponseSchema })
  async revokeProjectInvite(@Ctx() ctx: MarketplaceContextData, @Input() input: RevokeProjectInviteInput) {
    const userId = await this.currentApiUser.requireUserId(ctx);
    await this.membership.require(userId, input.projectId, 'members:manage');
    await this.revokeProjectInviteUseCase.execute(userId, input.projectId, input.inviteId);
    return toMutationSuccessOutput();
  }

  @Mutation({ input: RotateProjectInviteInputSchema, output: CreatedProjectInviteOutputSchema })
  async rotateProjectInvite(@Ctx() ctx: MarketplaceContextData, @Input() input: RotateProjectInviteInput) {
    const userId = await this.currentApiUser.requireUserId(ctx);
    await this.membership.require(userId, input.projectId, 'members:manage');
    const { invite, token } = await this.rotateProjectInviteUseCase.execute(userId, input.projectId, input.inviteId);
    return { ...toProjectInviteOutput(invite), token };
  }

  @Query({ input: ProjectIdInputSchema, output: ProjectMemberOutputSchema.array() })
  async listProjectMembers(@Ctx() ctx: MarketplaceContextData, @Input() projectId: ProjectIdInput) {
    const userId = await this.currentApiUser.requireUserId(ctx);
    const members = await this.listProjectMembersUseCase.execute(userId, projectId);
    return members.map((member) => ({
      id: member.id,
      userId: member.userId,
      role: member.role,
      displayName: member.user?.displayName ?? member.userId,
      email: member.user?.email ?? '',
      joinedAt: member.joinedAt.toISOString(),
    }));
  }

  @Mutation({ input: ManageProjectMemberInputSchema, output: MutationSuccessResponseSchema })
  async setProjectMemberRole(@Ctx() ctx: MarketplaceContextData, @Input() input: ManageProjectMemberInput) {
    const userId = await this.currentApiUser.requireUserId(ctx);
    await this.membership.require(userId, input.projectId, 'members:manage');
    await this.manageProjectMemberUseCase.setRole(userId, input.projectId, input.userId, input.role);
    return toMutationSuccessOutput();
  }

  @Mutation({ input: RemoveProjectMemberInputSchema, output: MutationSuccessResponseSchema })
  async removeProjectMember(@Ctx() ctx: MarketplaceContextData, @Input() input: RemoveProjectMemberInput) {
    const userId = await this.currentApiUser.requireUserId(ctx);
    await this.membership.require(userId, input.projectId, 'members:manage');
    await this.manageProjectMemberUseCase.remove(userId, input.projectId, input.userId);
    return toMutationSuccessOutput();
  }

  @Mutation({ input: SyncProjectInputSchema, output: SyncResultSchema })
  async syncProject(@Ctx() ctx: MarketplaceContextData, @Input() input: SyncProjectInput) {
    this.logger.info(`Syncing project id=${input.id}`);
    const { userId } = await this.currentTenant.require(ctx, 'resources:write');
    return this.syncProjectUseCase.execute(userId, toSyncProjectCommand(input));
  }
}
