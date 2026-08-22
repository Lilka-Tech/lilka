import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';

const STALE_STATUSES = new Set(['failed', 'quiescent', 'abandoned']);

/** Scopes that should appear in Cowork/Broker side panels (actionable workspaces). */
export function isActionablePendingScope(scope: ProjectScopeSummary, overlayFileCount = 0): boolean {
  const fileCount = overlayFileCount || scope.fileCount || 0;
  if (scope.pendingFeedback) return true;
  if (fileCount > 0) return true;
  if (scope.status === 'review_pending' || scope.status === 'conflicted' || scope.status === 'integration_pending' || scope.status === 'integrating') {
    return true;
  }
  if (STALE_STATUSES.has(scope.status)) return false;
  return scope.status === 'active' || scope.status === 'preparing';
}

export function filterActionablePendingScopes(
  scopes: ProjectScopeSummary[],
  overlayCountByScopeId: Map<string, number> = new Map(),
): ProjectScopeSummary[] {
  return scopes.filter((scope) => isActionablePendingScope(scope, overlayCountByScopeId.get(scope.id) ?? 0));
}

export function formatScopeOriginLabel(scope: ProjectScopeSummary): string {
  if (scope.owner.kind === 'agency_task') {
    return `Task · ${scope.owner.taskId.slice(0, 8)}`;
  }
  return `Chat · ${scope.owner.conversationId.slice(0, 8)}`;
}

export function formatScopePanelTitle(scope: ProjectScopeSummary): string {
  const origin = formatScopeOriginLabel(scope);
  if (scope.label.trim()) return `${scope.label} (${origin})`;
  return origin;
}
