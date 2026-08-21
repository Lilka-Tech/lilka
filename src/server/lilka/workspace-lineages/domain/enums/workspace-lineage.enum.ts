export enum WorkspaceStrategy {
  NEW = 'new',
  INHERIT = 'inherit',
  FORK = 'fork',
}

export enum WorkspaceLineageStatus {
  ACTIVE = 'active',
  PROMOTING = 'promoting',
  PROMOTED = 'promoted',
  PROMOTION_FAILED = 'promotion_failed',
  CONFLICTED = 'conflicted',
  ABANDONED = 'abandoned',
}

export enum WorkspaceSessionStatus {
  ACTIVE = 'active',
  INTEGRATED = 'integrated',
  ABANDONED = 'abandoned',
}

export enum TaskRevisionReviewStatus {
  UNREVIEWED = 'unreviewed',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  PROMOTED = 'promoted',
}

export enum TaskRevisionExecutionStatus {
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}
