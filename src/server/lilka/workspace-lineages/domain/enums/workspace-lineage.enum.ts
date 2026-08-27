export enum WorkspaceStrategy {
  NEW = 'new',
  INHERIT = 'inherit',
  FORK = 'fork',
}

export enum WorkspaceRootKind {
  PHYSICAL_CHECKOUT = 'physical_checkout',
  MANAGED_WORKTREE = 'managed_worktree',
}

export enum WorkspaceRootStatus {
  ACTIVE = 'active',
  SYNCING = 'syncing',
  CONFLICTED = 'conflicted',
  PAUSED = 'paused',
  FAILED = 'failed',
  CLOSED = 'closed',
}

export enum WorkspaceSyncStatus {
  SYNCED = 'synced',
  SYNC_PENDING = 'sync_pending',
  SYNCING = 'syncing',
  CONFLICTED = 'conflicted',
  BLOCKED_ACTIVE = 'blocked_active',
  FAILED = 'failed',
}

export enum TaskRevisionKind {
  AGENT_CHANGE = 'agent_change',
  CONFLICT_RESOLUTION = 'conflict_resolution',
  ROOT_PROMOTION_CONFLICT_RESOLUTION = 'root_promotion_conflict_resolution',
}

export enum WorkspaceRootPromotionStatus {
  PENDING = 'pending',
  PREPARING = 'preparing',
  MERGING = 'merging',
  RECONCILING = 'reconciling',
  VALIDATING = 'validating',
  COMMITTING = 'committing',
  UPDATING_REF = 'updating_ref',
  COMPLETED = 'completed',
  CONFLICTED = 'conflicted',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  CLEANUP_PENDING = 'cleanup_pending',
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
