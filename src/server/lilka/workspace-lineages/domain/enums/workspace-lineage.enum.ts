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

export enum WorkspaceBundleStatus {
  PREPARING = 'preparing',
  ACTIVE = 'active',
  DEGRADED = 'degraded',
  PROMOTING = 'promoting',
  PROMOTED = 'promoted',
  ABANDONED = 'abandoned',
}

export enum TaskRevisionSetStatus {
  OPEN = 'open',
  COMPLETE = 'complete',
  PARTIAL = 'partial',
  FAILED = 'failed',
}

export enum WorkspaceBundlePromotionStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETE = 'complete',
  PARTIAL = 'partial',
  BLOCKED = 'blocked',
  FAILED = 'failed',
}

export enum WorkspaceBundlePromotionMemberStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  PROMOTED = 'promoted',
  CONFLICTED = 'conflicted',
  FAILED = 'failed',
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
