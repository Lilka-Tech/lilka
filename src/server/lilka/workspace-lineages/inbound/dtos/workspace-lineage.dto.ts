import { z } from 'zod';
import {
  TaskRevisionExecutionStatus,
  TaskRevisionKind,
  TaskRevisionReviewStatus,
  WorkspaceLineageStatus,
  WorkspaceRootKind,
  WorkspaceRootPromotionStatus,
  WorkspaceRootStatus,
  WorkspaceSessionStatus,
  WorkspaceSyncStatus,
} from '../../domain/enums/workspace-lineage.enum';

export namespace WorkspaceLineageDto {
  export const Revision = z
    .object({
      id: z.string(),
      taskId: z.string(),
      attempt: z.number(),
      executionAttemptId: z.string().nullable().optional(),
      revisionSetId: z.string().nullable().optional(),
      lineageId: z.string(),
      workspaceRootId: z.string().nullable().optional(),
      workspaceSessionId: z.string().nullable().optional(),
      parentRevisionId: z.string().nullable().optional(),
      observedStartSha: z.string().nullable().optional(),
      baseSha: z.string(),
      headSha: z.string(),
      branch: z.string(),
      worktreePath: z.string().nullable().optional(),
      changedFiles: z.array(z.string()).nullable().optional(),
      patch: z.string().nullable().optional(),
      integrationCommitSha: z.string().nullable().optional(),
      kind: z.enum(TaskRevisionKind),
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
      workspaceBundleId: z.string().nullable().optional(),
      repositoryRelativePath: z.string().nullable().optional(),
      repositoryId: z.string().nullable().optional(),
      repositoryPath: z.string(),
      workspaceRootId: z.string().nullable().optional(),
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
      workspaceRootId: z.string().nullable().optional(),
      ordinal: z.number(),
      initialSha: z.string(),
      finalSha: z.string().nullable().optional(),
      integrationCommitSha: z.string().nullable().optional(),
      syncedRootSha: z.string().nullable().optional(),
      pendingRootSha: z.string().nullable().optional(),
      syncStatus: z.enum(WorkspaceSyncStatus),
      conflictData: z.record(z.string(), z.unknown()).nullable().optional(),
      reconciliationAttempts: z.number(),
      worktreePath: z.string(),
      branch: z.string(),
      status: z.enum(WorkspaceSessionStatus),
      closedAt: z.coerce.date().nullable().optional(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date(),
    })
    .strict();

  export const RevisionWithLineage = z.object({ revision: Revision, lineage: Lineage }).strict();
  export const Root = z
    .object({
      id: z.string(),
      projectId: z.string().nullable().optional(),
      repositoryId: z.string(),
      repositoryPath: z.string(),
      gitCommonDir: z.string(),
      branch: z.string(),
      worktreePath: z.string(),
      kind: z.enum(WorkspaceRootKind),
      sourceRootId: z.string().nullable().optional(),
      sourceBaseSha: z.string().nullable().optional(),
      headSha: z.string(),
      lastPromotedHeadSha: z.string().nullable().optional(),
      status: z.enum(WorkspaceRootStatus),
      syncError: z.string().nullable().optional(),
      upstream: z.string().nullable().optional(),
      ahead: z.number().nullable().optional(),
      behind: z.number().nullable().optional(),
      publishedSha: z.string().nullable().optional(),
      publishError: z.string().nullable().optional(),
      publishedAt: z.coerce.date().nullable().optional(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date(),
    })
    .strict();
  export const QueryRootsInput = z.object({ projectId: z.uuid(), repositoryId: z.string().optional() });
  export const CreateFeatureRootInput = z.object({
    projectId: z.uuid(),
    repositoryId: z.string().optional(),
    sourceRootId: z.uuid(),
    branch: z.string().min(1),
  });
  export const RootMutationInput = z.object({ rootId: z.uuid() });
  export const RootPromotionMutationInput = z.object({ promotionId: z.uuid() });
  export const CompleteRootPromotionInput = RootPromotionMutationInput.extend({
    validationResult: z.string().optional(),
    strategy: z.enum(['prefer_integrated', 'prefer_current']).optional(),
  });
  export const QueryRootPromotionsInput = z.object({ rootId: z.uuid() });
  export const ConversationSegmentInput = z.object({ conversationId: z.uuid() });
  export const ContinueConversationInput = ConversationSegmentInput.extend({ rootId: z.uuid(), repositoryId: z.string().optional() });
  export const ConversationSegment = z
    .object({
      id: z.string(),
      conversationId: z.string(),
      ordinal: z.number(),
      rootSelection: z.record(z.string(), z.string()),
      lineageIds: z.array(z.string()),
      branches: z.record(z.string(), z.string()),
      endedAt: z.coerce.date().nullable().optional(),
      startedAt: z.coerce.date(),
    })
    .strict();
  export const Reconciliation = z
    .object({
      id: z.string(),
      lineageId: z.string(),
      sessionId: z.string(),
      ownerTaskId: z.string(),
      rootHeadSha: z.string(),
      promotionId: z.string().nullable().optional(),
      technicalWorktreePath: z.string().nullable().optional(),
      originalRevisionId: z.string().nullable().optional(),
      originalPatch: z.string().nullable().optional(),
      conflictData: z.record(z.string(), z.unknown()).nullable().optional(),
      attempt: z.number(),
      status: z.enum(['pending', 'running', 'completed', 'failed']),
      reconciliationTaskId: z.string().nullable().optional(),
      error: z.string().nullable().optional(),
      completedAt: z.coerce.date().nullable().optional(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date(),
    })
    .strict();
  export const RootPromotion = z
    .object({
      id: z.string(),
      sourceRootId: z.string(),
      promotedRootId: z.string(),
      expectedSourceHeadSha: z.string(),
      promotedHeadSha: z.string(),
      resultHeadSha: z.string().nullable().optional(),
      mergeCommitSha: z.string().nullable().optional(),
      technicalWorktreePath: z.string().nullable().optional(),
      status: z.enum(WorkspaceRootPromotionStatus),
      attempt: z.number(),
      conflictData: z.record(z.string(), z.unknown()).nullable().optional(),
      validationResult: z.string().nullable().optional(),
      error: z.string().nullable().optional(),
      completedAt: z.coerce.date().nullable().optional(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date(),
    })
    .strict();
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
export const WorkspaceRootSchema = WorkspaceLineageDto.Root;
export const WorkspaceRootsOutput = z.array(WorkspaceLineageDto.Root);
export const QueryWorkspaceRootsInput = WorkspaceLineageDto.QueryRootsInput;
export const CreateFeatureRootInput = WorkspaceLineageDto.CreateFeatureRootInput;
export const WorkspaceRootMutationInput = WorkspaceLineageDto.RootMutationInput;
export const WorkspaceRootPromotionMutationInput = WorkspaceLineageDto.RootPromotionMutationInput;
export const CompleteWorkspaceRootPromotionInput = WorkspaceLineageDto.CompleteRootPromotionInput;
export const QueryWorkspaceRootPromotionsInput = WorkspaceLineageDto.QueryRootPromotionsInput;
export const WorkspaceRootPromotionSchema = WorkspaceLineageDto.RootPromotion;
export const WorkspaceRootPromotionsOutput = z.array(WorkspaceLineageDto.RootPromotion);
export const ConversationWorkspaceSegmentInput = WorkspaceLineageDto.ConversationSegmentInput;
export const ContinueConversationWorkspaceInput = WorkspaceLineageDto.ContinueConversationInput;
export const ConversationWorkspaceSegmentsOutput = z.array(WorkspaceLineageDto.ConversationSegment);
export const QueryWorkspaceReconciliationsInput = z.object({ projectId: z.uuid() });
export const WorkspaceReconciliationsOutput = z.array(WorkspaceLineageDto.Reconciliation);
export const SubscribeWorkspaceRootEventsInput = z.object({ projectId: z.uuid(), fromSequence: z.number().int().nonnegative().optional() });
export const WorkspaceRootEventOutput = z
  .object({
    id: z.string(),
    projectId: z.string(),
    rootId: z.string(),
    sequence: z.number(),
    type: z.string(),
    payload: z.record(z.string(), z.unknown()).nullable(),
    occurredAt: z.coerce.date(),
  })
  .strict();
export const WorkspaceOperationOutput = z.object({ success: z.boolean() }).strict();
