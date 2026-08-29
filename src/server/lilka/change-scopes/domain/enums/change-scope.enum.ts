export enum ChangeScopeOwnerKind {
  AGENCY_TASK = 'agency_task',
  AGENT_RUN = 'agent_run',
  USER_TERMINAL = 'user_terminal',
}

export enum ChangeScopeStatus {
  PREPARING = 'preparing',
  ACTIVE = 'active',
  QUIESCENT = 'quiescent',
  REVIEW_PENDING = 'review_pending',
  INTEGRATION_PENDING = 'integration_pending',
  INTEGRATING = 'integrating',
  INTEGRATED = 'integrated',
  CONFLICTED = 'conflicted',
  FAILED = 'failed',
  ABANDONED = 'abandoned',
}

export enum ChangeScopeFreshness {
  LIVE = 'live',
  RECONCILING = 'reconciling',
  STALE = 'stale',
  FAILED = 'failed',
}

export enum WorkspaceLeaseMode {
  READ = 'read',
  WRITE = 'write',
}

export enum ChangeScopeEventType {
  SCOPE_PREPARING = 'scope.preparing',
  SCOPE_READY = 'scope.ready',
  LEASE_OPENED = 'lease.opened',
  FILESYSTEM_CHANGED = 'filesystem.changed',
  SNAPSHOT_STARTED = 'snapshot.started',
  SNAPSHOT_COMPLETED = 'snapshot.completed',
  SNAPSHOT_FAILED = 'snapshot.failed',
  LEASE_CLOSED = 'lease.closed',
  REVIEW_FEEDBACK_ADDED = 'review.feedback_added',
  REVIEW_FEEDBACK_RESOLVED = 'review.feedback_resolved',
  INTEGRATION_SCHEDULED = 'integration.scheduled',
  INTEGRATION_STARTED = 'integration.started',
  INTEGRATION_COMPLETED = 'integration.completed',
  INTEGRATION_CONFLICTED = 'integration.conflicted',
  SCOPE_ABANDONED = 'scope.abandoned',
}
