import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import { CurrentApiUserContract } from '@/server/api/users/domain/contracts/current-api-user.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { CloudProjectAuthService } from '../../domain/services/cloud-project-auth.service';
import { CloudTaskService } from '../../domain/services/cloud-task.service';
import { CloudTaskLiveEventService } from '../../domain/services/cloud-task-live-event.service';
import {
  CloudTaskCommentListResponseSchema,
  CloudTaskListResponseSchema,
  CloudTaskLiveEventSchema,
  QueryCloudTaskCommentsInput,
  QueryCloudTasksByAgencyInput,
  SubscriptionAgencyCloudTasksInput,
} from '../dtos/cloud-task.dto';

@Router({ alias: 'cloudTasks' })
export class CloudTaskRouter {
  constructor(
    @InjectPinoLogger(CloudTaskRouter.name)
    private readonly logger: PinoLogger,
    private readonly cloudTasks: CloudTaskService,
    private readonly liveEvents: CloudTaskLiveEventService,
    private readonly currentTenant: CurrentTenantContract,
    private readonly currentApiUser: CurrentApiUserContract,
    private readonly projectAuth: CloudProjectAuthService,
  ) {}

  @Query({ input: QueryCloudTasksByAgencyInput, output: CloudTaskListResponseSchema })
  async listByAgency(@Ctx() ctx: MarketplaceContextData, @Input() input: { agencyId: string }) {
    const { tenantId } = await this.currentTenant.require(ctx, 'resources:read');
    const userId = await this.currentApiUser.requireUserId(ctx);
    const accessibleProjectIds = await this.projectAuth.listMemberProjectIds(userId, tenantId);
    const tasks = await this.cloudTasks.listAgencyTasks(tenantId, input.agencyId);
    return tasks.filter((task) => accessibleProjectIds.has(task.projectId)).map((task) => this.cloudTasks.toTaskPayload(task));
  }

  @Query({ input: QueryCloudTaskCommentsInput, output: CloudTaskCommentListResponseSchema })
  async listTaskComments(@Ctx() ctx: MarketplaceContextData, @Input() input: { taskId: string }) {
    const { tenantId } = await this.currentTenant.require(ctx, 'resources:read');
    const userId = await this.currentApiUser.requireUserId(ctx);
    const task = await this.cloudTasks.requireById(tenantId, input.taskId);
    await this.projectAuth.assertProjectMember(userId, task.projectId, 'viewer', tenantId);
    const comments = await this.cloudTasks.listTaskComments(tenantId, input.taskId);
    return comments.map((comment) => this.cloudTasks.toCommentPayload(comment));
  }

  @Subscription({ input: SubscriptionAgencyCloudTasksInput, output: CloudTaskLiveEventSchema })
  async *subscribeAgencyCloudTasks(@Ctx() ctx: MarketplaceContextData, @Input() input: { agencyId: string }, @Options() options: ProcedureOptions) {
    this.logger.debug(`agencyId="${input.agencyId}"`);
    const { tenantId } = await this.currentTenant.require(ctx, 'resources:read');
    const userId = await this.currentApiUser.requireUserId(ctx);
    const accessibleProjectIds = await this.projectAuth.listMemberProjectIds(userId, tenantId);
    const snapshot = await this.cloudTasks.listAgencySnapshot(tenantId, input.agencyId);
    const tasks = snapshot.tasks.filter((task) => accessibleProjectIds.has(task.projectId));
    const taskIds = new Set(tasks.map((task) => task.id));
    yield {
      type: 'snapshot' as const,
      agencyId: input.agencyId,
      tasks: tasks.map((task) => this.cloudTasks.toTaskPayload(task)),
      comments: snapshot.comments.filter((comment) => taskIds.has(comment.taskId)).map((comment) => this.cloudTasks.toCommentPayload(comment)),
    };
    for await (const event of this.liveEvents.subscribeAgency(input.agencyId, options.signal)) {
      if (event.type !== 'snapshot' && !accessibleProjectIds.has(event.task.projectId as string)) continue;
      yield event;
    }
  }
}
