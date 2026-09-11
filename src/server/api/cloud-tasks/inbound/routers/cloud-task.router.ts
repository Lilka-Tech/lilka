import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { CloudTaskService } from '../../domain/services/cloud-task.service';
import { CloudTaskLiveEventService } from '../../domain/services/cloud-task-live-event.service';
import {
  CloudTaskListResponseSchema,
  CloudTaskLiveEventSchema,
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
  ) {}

  @Query({ input: QueryCloudTasksByAgencyInput, output: CloudTaskListResponseSchema })
  async listByAgency(@Ctx() ctx: MarketplaceContextData, @Input() input: { agencyId: string }) {
    const { tenantId } = await this.currentTenant.require(ctx, 'resources:read');
    const tasks = await this.cloudTasks.listAgencyTasks(tenantId, input.agencyId);
    return tasks.map((task) => this.cloudTasks.toTaskPayload(task));
  }

  @Subscription({ input: SubscriptionAgencyCloudTasksInput, output: CloudTaskLiveEventSchema })
  async *subscribeAgencyCloudTasks(
    @Ctx() ctx: MarketplaceContextData,
    @Input() input: { agencyId: string },
    @Options() options: ProcedureOptions,
  ) {
    this.logger.debug(`agencyId="${input.agencyId}"`);
    const { tenantId } = await this.currentTenant.require(ctx, 'resources:read');
    const snapshot = await this.cloudTasks.listAgencySnapshot(tenantId, input.agencyId);
    yield {
      type: 'snapshot' as const,
      agencyId: input.agencyId,
      tasks: snapshot.tasks.map((task) => this.cloudTasks.toTaskPayload(task)),
      comments: snapshot.comments.map((comment) => this.cloudTasks.toCommentPayload(comment)),
    };
    for await (const event of this.liveEvents.subscribeAgency(input.agencyId, options.signal)) {
      yield event;
    }
  }
}
