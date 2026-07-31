import { z } from 'zod';
import { TaskRevisionExecutionStatus, TaskRevisionReviewStatus, WorkspaceLineageStatus } from '../../domain/enums/workspace-lineage.enum';

export namespace WorkspaceLineageDto {
  export const Revision = z
    .object({
      id: z.string(),
      taskId: z.string(),
      attempt: z.number(),
      executionAttemptId: z.string().nullable().optional(),
      lineageId: z.string(),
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
      rootTaskId: z.string(),
      parentLineageId: z.string().nullable().optional(),
      forkedFromRevisionId: z.string().nullable().optional(),
      destinationBranch: z.string(),
      baseSha: z.string(),
      continuationHeadSha: z.string(),
      activeWorktreePath: z.string().nullable().optional(),
      activeBranch: z.string().nullable().optional(),
      activeTaskId: z.string().nullable().optional(),
      status: z.enum(WorkspaceLineageStatus),
      promotedRevisionId: z.string().nullable().optional(),
      retentionUntil: z.coerce.date().nullable().optional(),
      promotedAt: z.coerce.date().nullable().optional(),
      abandonedAt: z.coerce.date().nullable().optional(),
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
  export const CleanupLineageOutput = z.object({ cleaned: z.boolean(), reason: z.string().optional() }).strict();
}

export const QueryRevisionByTaskInput = WorkspaceLineageDto.QueryRevisionByTaskInput;
export const RevisionWithLineageSchema = WorkspaceLineageDto.RevisionWithLineage;
export const ReviewRevisionInput = WorkspaceLineageDto.ReviewRevisionInput;
export const TaskRevisionSchema = WorkspaceLineageDto.Revision;
export const PromoteRevisionInput = WorkspaceLineageDto.PromoteRevisionInput;
export const PromoteRevisionOutput = WorkspaceLineageDto.PromoteRevisionOutput;
export const LineageMutationInput = WorkspaceLineageDto.LineageMutationInput;
export const WorkspaceLineageSchema = WorkspaceLineageDto.Lineage;
export const CleanupLineageOutput = WorkspaceLineageDto.CleanupLineageOutput;
