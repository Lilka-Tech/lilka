import { z } from 'zod';
import {
  TaskRevisionExecutionStatus,
  TaskRevisionReviewStatus,
  WorkspaceLineageStatus,
  WorkspaceSessionStatus,
} from '../../domain/enums/workspace-lineage.enum';

export namespace WorkspaceLineageDto {
  export const Revision = z
    .object({
      id: z.string(),
      taskId: z.string(),
      attempt: z.number(),
      executionAttemptId: z.string().nullable().optional(),
      lineageId: z.string(),
      workspaceSessionId: z.string().nullable().optional(),
      parentRevisionId: z.string().nullable().optional(),
      observedStartSha: z.string().nullable().optional(),
      baseSha: z.string(),
      headSha: z.string(),
      branch: z.string(),
      worktreePath: z.string().nullable().optional(),
      changedFiles: z.array(z.string()).nullable().optional(),
      validationSummary: z.string().nullable().optional(),
      executionStatus: z.enum(TaskRevisionExecutionStatus),
      traceId: z.string().nullable().optional(),
      reviewStatus: z.enum(TaskRevisionReviewStatus),
      reviewedBy: z.string().nullable().optional(),
      reviewNote: z.string().nullable().optional(),
      reviewedAt: z.coerce.date().nullable().optional(),
      promotedAt: z.coerce.date().nullable().optional(),
      promotionError: z.string().nullable().optional(),
      createdAt: z.coerce.date(),
    })
    .strict();

  export const Lineage = z
    .object({
      id: z.string(),
      projectId: z.string().nullable().optional(),
      repositoryPath: z.string(),
      rootTaskId: z.string().nullable().optional(),
      rootConversationId: z.string().nullable().optional(),
      parentLineageId: z.string().nullable().optional(),
      forkedFromRevisionId: z.string().nullable().optional(),
      destinationBranch: z.string(),
      baseSha: z.string(),
      continuationHeadSha: z.string(),
      activeWorktreePath: z.string().nullable().optional(),
      activeBranch: z.string().nullable().optional(),
      activeTaskId: z.string().nullable().optional(),
      activeSessionId: z.string().nullable().optional(),
      status: z.enum(WorkspaceLineageStatus),
      promotedRevisionId: z.string().nullable().optional(),
      retentionUntil: z.coerce.date().nullable().optional(),
      promotedAt: z.coerce.date().nullable().optional(),
      abandonedAt: z.coerce.date().nullable().optional(),
      lastMeaningfulActivityAt: z.coerce.date().nullable().optional(),
      promotionEligibleAt: z.coerce.date().nullable().optional(),
      pendingFeedback: z.boolean(),
      promotionError: z.string().nullable().optional(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date(),
    })
    .strict();

  export const Session = z
    .object({
      id: z.string(),
      lineageId: z.string(),
      ordinal: z.number(),
      initialSha: z.string(),
      finalSha: z.string().nullable().optional(),
      integrationCommitSha: z.string().nullable().optional(),
      worktreePath: z.string(),
      branch: z.string(),
      status: z.enum(WorkspaceSessionStatus),
      closedAt: z.coerce.date().nullable().optional(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date(),
    })
    .strict();

  export const RevisionWithLineage = z.object({ revision: Revision, lineage: Lineage }).strict();
  export const QueryRevisionByTaskInput = z.object({ taskId: z.uuid() });
  export const ReviewRevisionInput = z.object({
    revisionId: z.uuid(),
    status: z.enum([TaskRevisionReviewStatus.APPROVED, TaskRevisionReviewStatus.REJECTED]),
    reviewedBy: z.string().nullable().optional(),
    note: z.string().nullable().optional(),
  });
  export const PromoteRevisionInput = z.object({ revisionId: z.uuid() });
  export const PromoteRevisionOutput = z
    .object({
      promoted: z.boolean(),
      revision: Revision,
      error: z.string().optional(),
    })
    .strict();
  export const LineageMutationInput = z.object({ lineageId: z.uuid() });
  export const Sessions = z.array(Session);
  export const SetPendingFeedbackInput = z.object({ lineageId: z.uuid(), pending: z.boolean() });
  export const CleanupLineageOutput = z.object({ cleaned: z.boolean(), reason: z.string().optional() }).strict();
  export const QueryTaskBundlePromotionInput = z.object({ taskId: z.string().min(1) });
  export const TaskBundlePromotion = z
    .object({
      id: z.string(),
      taskId: z.string(),
      status: z.enum(['pending', 'running', 'blocked', 'partial', 'failed', 'conflicted', 'complete']),
      error: z.string().nullable(),
      completedAt: z.coerce.date().nullable(),
      updatedAt: z.coerce.date(),
      members: z.array(
        z.object({
          repositoryId: z.string(),
          repositoryRelativePath: z.string(),
          status: z.enum(['pending', 'running', 'complete', 'conflicted', 'failed']),
          error: z.string().nullable(),
          promotedSha: z.string().nullable(),
          completedAt: z.coerce.date().nullable(),
        }),
      ),
    })
    .strict();
}

export const QueryRevisionByTaskInput = WorkspaceLineageDto.QueryRevisionByTaskInput;
export const RevisionWithLineageSchema = WorkspaceLineageDto.RevisionWithLineage;
export const ReviewRevisionInput = WorkspaceLineageDto.ReviewRevisionInput;
export const TaskRevisionSchema = WorkspaceLineageDto.Revision;
export const PromoteRevisionInput = WorkspaceLineageDto.PromoteRevisionInput;
export const PromoteRevisionOutput = WorkspaceLineageDto.PromoteRevisionOutput;
export const LineageMutationInput = WorkspaceLineageDto.LineageMutationInput;
export const WorkspaceSessionsOutput = WorkspaceLineageDto.Sessions;
export const SetPendingFeedbackInput = WorkspaceLineageDto.SetPendingFeedbackInput;
export const WorkspaceLineageSchema = WorkspaceLineageDto.Lineage;
export const CleanupLineageOutput = WorkspaceLineageDto.CleanupLineageOutput;
export const QueryTaskBundlePromotionInput = WorkspaceLineageDto.QueryTaskBundlePromotionInput;
export const TaskBundlePromotionSchema = WorkspaceLineageDto.TaskBundlePromotion;
