import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { TaskRevisionReviewStatus } from '../../domain/enums/workspace-lineage.enum';
import { WorkspaceBundlePromotionService } from '../../domain/services/workspace-bundle-promotion.service';
import { WorkspaceLineageService } from '../../domain/services/workspace-lineage.service';
import {
  CleanupLineageOutput,
  LineageMutationInput,
  PromoteRevisionInput,
  PromoteRevisionOutput,
  QueryRevisionByTaskInput,
  QueryTaskBundlePromotionInput,
  ReviewRevisionInput,
  RevisionWithLineageSchema,
  SetPendingFeedbackInput,
  TaskBundlePromotionSchema,
  TaskRevisionSchema,
  WorkspaceLineageSchema,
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
  ) {}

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

  @Mutation({ input: PromoteRevisionInput, output: PromoteRevisionOutput })
  async promoteRevision(@Input() input: { revisionId: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const result = await this.service.promoteRevision(input.revisionId);
    this.logger.debug(`completed promoted=${result.promoted}`);
    return result;
  }

  @Mutation({ input: LineageMutationInput, output: PromoteRevisionOutput })
  async integrateWorkspaceNow(@Input() input: { lineageId: string }) {
    return this.service.integrateNow(input.lineageId);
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
