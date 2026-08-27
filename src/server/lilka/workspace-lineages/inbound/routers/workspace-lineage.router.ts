import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { TaskRevisionReviewStatus } from '../../domain/enums/workspace-lineage.enum';
import { ConversationWorkspaceResolverService } from '../../domain/services/conversation-workspace-resolver.service';
import { WorkspaceBundlePromotionService } from '../../domain/services/workspace-bundle-promotion.service';
import { WorkspaceLineageService } from '../../domain/services/workspace-lineage.service';
import { WorkspaceRootService } from '../../domain/services/workspace-root.service';
import { WorkspaceRootEventService } from '../../domain/services/workspace-root-event.service';
import { WorkspaceRootIntegrationCoordinatorService } from '../../domain/services/workspace-root-integration-coordinator.service';
import { WorkspaceRootPromotionService } from '../../domain/services/workspace-root-promotion.service';
import {
  CleanupLineageOutput,
  CompleteWorkspaceRootPromotionInput,
  ContinueConversationWorkspaceInput,
  ConversationWorkspaceSegmentInput,
  ConversationWorkspaceSegmentsOutput,
  CreateFeatureRootInput,
  LineageMutationInput,
  QueryRevisionByTaskInput,
  QueryTaskBundlePromotionInput,
  QueryWorkspaceReconciliationsInput,
  QueryWorkspaceRootPromotionsInput,
  QueryWorkspaceRootsInput,
  ReviewRevisionInput,
  RevisionWithLineageSchema,
  SetPendingFeedbackInput,
  SubscribeWorkspaceRootEventsInput,
  TaskBundlePromotionSchema,
  TaskRevisionSchema,
  WorkspaceLineageSchema,
  WorkspaceOperationOutput,
  WorkspaceReconciliationsOutput,
  WorkspaceRootEventOutput,
  WorkspaceRootMutationInput,
  WorkspaceRootPromotionMutationInput,
  WorkspaceRootPromotionSchema,
  WorkspaceRootPromotionsOutput,
  WorkspaceRootSchema,
  WorkspaceRootsOutput,
  WorkspaceSessionsOutput,
} from '../dtos/workspace-lineage.dto';

@Router()
export class WorkspaceLineageRouter {
  /**
   * The local tRPC transport currently has no authenticated caller identity.
   * Project scope therefore comes from the task/revision lineage itself; fields
   * such as reviewedBy are audit metadata, never authorization credentials.
   */
  constructor(
    @InjectPinoLogger(WorkspaceLineageRouter.name)
    private readonly logger: PinoLogger,
    private readonly service: WorkspaceLineageService,
    private readonly bundlePromotions: WorkspaceBundlePromotionService,
    private readonly roots: WorkspaceRootService,
    private readonly coordinator: WorkspaceRootIntegrationCoordinatorService,
    private readonly rootPromotions: WorkspaceRootPromotionService,
    private readonly conversationWorkspaces: ConversationWorkspaceResolverService,
    private readonly rootEvents: WorkspaceRootEventService,
  ) {}

  @Subscription({ input: SubscribeWorkspaceRootEventsInput, output: WorkspaceRootEventOutput })
  async *subscribeWorkspaceRootEvents(
    @Input() input: { projectId: string; fromSequence?: number },
    @Options() options: ProcedureOptions,
  ): AsyncGenerator<{
    id: string;
    projectId: string;
    rootId: string;
    sequence: number;
    type: string;
    payload: Record<string, unknown> | null;
    occurredAt: Date;
  }> {
    for await (const event of this.rootEvents.subscribe(input.projectId, input.fromSequence ?? 0, options.signal)) {
      yield {
        id: event.id,
        projectId: event.projectId,
        rootId: event.rootId,
        sequence: event.sequence,
        type: event.type,
        payload: event.payload ?? null,
        occurredAt: event.occurredAt,
      };
    }
  }

  @Query({ input: ConversationWorkspaceSegmentInput, output: ConversationWorkspaceSegmentsOutput })
  queryConversationWorkspaceSegments(@Input() input: { conversationId: string }) {
    return this.conversationWorkspaces.listSegments(input.conversationId as never);
  }

  @Mutation({ input: ContinueConversationWorkspaceInput, output: WorkspaceLineageSchema })
  async continueConversationInWorkspaceRoot(@Input() input: { conversationId: string; rootId: string; repositoryId?: string }) {
    return (await this.conversationWorkspaces.continueInRoot(input.conversationId as never, input.rootId, input.repositoryId)).lineage;
  }

  @Query({ input: QueryWorkspaceReconciliationsInput, output: WorkspaceReconciliationsOutput })
  queryWorkspaceReconciliations(@Input() input: { projectId: string }) {
    return this.coordinator.listReconciliations(input.projectId);
  }

  @Query({ input: QueryWorkspaceRootsInput, output: WorkspaceRootsOutput })
  queryWorkspaceRoots(@Input() input: { projectId: string; repositoryId?: string }) {
    return this.roots.list(input.projectId, input.repositoryId);
  }

  @Mutation({ input: CreateFeatureRootInput, output: WorkspaceRootSchema })
  createFeatureWorkspaceRoot(@Input() input: { projectId: string; repositoryId?: string; sourceRootId: string; branch: string }) {
    return this.roots.createFeatureRoot(input);
  }

  @Mutation({ input: WorkspaceRootMutationInput, output: WorkspaceRootSchema })
  publishWorkspaceRoot(@Input() input: { rootId: string }) {
    return this.roots.publish(input.rootId);
  }

  @Mutation({ input: WorkspaceRootMutationInput, output: WorkspaceRootSchema })
  closeWorkspaceRoot(@Input() input: { rootId: string }) {
    return this.roots.close(input.rootId);
  }

  @Query({ input: QueryWorkspaceRootPromotionsInput, output: WorkspaceRootPromotionsOutput })
  queryWorkspaceRootPromotions(@Input() input: { rootId: string }) {
    return this.rootPromotions.list(input.rootId);
  }

  @Mutation({ input: WorkspaceRootMutationInput, output: WorkspaceRootPromotionSchema })
  promoteWorkspaceRoot(@Input() input: { rootId: string }) {
    return this.rootPromotions.promote(input.rootId);
  }

  @Mutation({ input: WorkspaceRootPromotionMutationInput, output: WorkspaceRootPromotionSchema })
  retryWorkspaceRootPromotion(@Input() input: { promotionId: string }) {
    return this.rootPromotions.retry(input.promotionId);
  }

  @Mutation({ input: CompleteWorkspaceRootPromotionInput, output: WorkspaceRootPromotionSchema })
  completeWorkspaceRootPromotion(@Input() input: { promotionId: string; validationResult?: string; strategy?: 'prefer_integrated' | 'prefer_current' }) {
    return this.rootPromotions.completeResolution(input.promotionId, input.validationResult, input.strategy);
  }

  @Mutation({ input: LineageMutationInput, output: WorkspaceOperationOutput })
  async retryWorkspaceConflict(@Input() input: { lineageId: string }) {
    await this.coordinator.retryConflict(input.lineageId);
    return { success: true };
  }

  @Query({ input: QueryTaskBundlePromotionInput, output: TaskBundlePromotionSchema.nullable() })
  queryTaskBundlePromotion(@Input() input: { taskId: string }) {
    return this.bundlePromotions.queryByTask(input.taskId);
  }

  @Query({ input: QueryRevisionByTaskInput, output: RevisionWithLineageSchema.nullable() })
  async queryRevisionByTask(@Input() input: { taskId: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const result = await this.service.queryRevisionByTask(input.taskId);
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  @Query({ input: LineageMutationInput, output: WorkspaceSessionsOutput })
  async queryWorkspaceSessions(@Input() input: { lineageId: string }) {
    return this.service.querySessionsByLineage(input.lineageId);
  }

  @Mutation({ input: ReviewRevisionInput, output: TaskRevisionSchema })
  async reviewRevision(
    @Input()
    input: {
      revisionId: string;
      status: TaskRevisionReviewStatus.APPROVED | TaskRevisionReviewStatus.REJECTED;
      reviewedBy?: string | null;
      note?: string | null;
    },
  ) {
    this.logger.debug(`input=${JSON.stringify({ revisionId: input.revisionId, status: input.status })}`);
    const result = await this.service.reviewRevision(input.revisionId, input.status, {
      reviewedBy: input.reviewedBy,
      note: input.note,
    });
    this.logger.debug('completed');
    return result;
  }

  @Mutation({ input: LineageMutationInput, output: WorkspaceLineageSchema })
  async deferWorkspacePromotion(@Input() input: { lineageId: string }) {
    return this.service.deferPromotion(input.lineageId);
  }

  @Mutation({ input: SetPendingFeedbackInput, output: WorkspaceLineageSchema })
  async setWorkspacePendingFeedback(@Input() input: { lineageId: string; pending: boolean }) {
    return this.service.setPendingFeedback(input.lineageId, input.pending);
  }

  @Mutation({ input: LineageMutationInput, output: WorkspaceLineageSchema })
  async abandonWorkspaceLineage(@Input() input: { lineageId: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const result = await this.service.abandonLineage(input.lineageId);
    this.logger.debug('completed');
    return result;
  }

  @Mutation({ input: LineageMutationInput, output: CleanupLineageOutput })
  async cleanupWorkspaceLineage(@Input() input: { lineageId: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const result = await this.service.cleanupLineage(input.lineageId);
    this.logger.debug(`completed cleaned=${result.cleaned}`);
    return result;
  }
}
