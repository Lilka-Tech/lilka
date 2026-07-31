export enum WorkspaceStrategy {
  NEW = 'new',
  INHERIT = 'inherit',
  FORK = 'fork',
}

export enum WorkspaceLineageStatus {
  ACTIVE = 'active',
  PROMOTED = 'promoted',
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
