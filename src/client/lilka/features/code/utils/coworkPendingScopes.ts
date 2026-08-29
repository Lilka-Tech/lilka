import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { isScopeIntegrated } from '@/client/lilka/features/code/utils/scopeIntegration';

const STALE_STATUSES = new Set(['failed', 'quiescent', 'abandoned']);

const STATUS_PRECEDENCE: Record<string, number> = {
  review_pending: 80,
  conflicted: 75,
  integration_pending: 70,
  integrating: 65,
  active: 60,
  preparing: 55,
  quiescent: 50,
  failed: 30,
  abandoned: 20,
  integrated: 10,
};

function scopeOwnerKey(scope: ProjectScopeSummary): string {
  if (scope.owner.kind === 'agency_task') return `task:${scope.owner.taskId}`;
  if (scope.owner.kind === 'agent_run') return `conversation:${scope.owner.conversationId}`;
  return `terminal:${scope.owner.terminalSessionId}`;
}

function scopeActivityAt(scope: ProjectScopeSummary): number {
  const value = scope.lastMeaningfulActivityAt ?? scope.updatedAt;
  return value ? new Date(value).getTime() : 0;
}

function compareScopePrecedence(left: ProjectScopeSummary, right: ProjectScopeSummary, overlayFileCount = 0, overlayRightCount = 0): number {
  if (left.pendingFeedback !== right.pendingFeedback) return left.pendingFeedback ? 1 : -1;
  const statusDelta = (STATUS_PRECEDENCE[left.status] ?? 0) - (STATUS_PRECEDENCE[right.status] ?? 0);
  if (statusDelta !== 0) return statusDelta;
  const leftFiles = overlayFileCount || left.fileCount || 0;
  const rightFiles = overlayRightCount || right.fileCount || 0;
  if (leftFiles !== rightFiles) return leftFiles - rightFiles;
  return scopeActivityAt(left) - scopeActivityAt(right);
}

/** One workspace per chat/task — hides legacy duplicate scopes for the same owner. */
export function dedupeScopesByOwner(scopes: ProjectScopeSummary[], overlayCountByScopeId: Map<string, number> = new Map()): ProjectScopeSummary[] {
  const bestByOwner = new Map<string, ProjectScopeSummary>();
  for (const scope of scopes) {
    const key = scopeOwnerKey(scope);
    const existing = bestByOwner.get(key);
    if (!existing || compareScopePrecedence(scope, existing, overlayCountByScopeId.get(scope.id) ?? 0, overlayCountByScopeId.get(existing.id) ?? 0) > 0) {
      bestByOwner.set(key, scope);
    }
  }
  return [...bestByOwner.values()].sort((left, right) => scopeActivityAt(right) - scopeActivityAt(left));
}

/** Scopes that should appear in Cowork/Broker side panels (actionable workspaces). */
export function isActionablePendingScope(scope: ProjectScopeSummary, overlayFileCount = 0): boolean {
  if (isScopeIntegrated(scope)) return false;
  const fileCount = overlayFileCount || scope.fileCount || 0;
  if (scope.pendingFeedback) return true;
  if (fileCount > 0) return true;
  if (scope.status === 'review_pending' || scope.status === 'conflicted' || scope.status === 'integration_pending' || scope.status === 'integrating') {
    return true;
  }
  if (STALE_STATUSES.has(scope.status)) return false;
  return scope.status === 'active' || scope.status === 'preparing';
}

export function filterActionablePendingScopes(scopes: ProjectScopeSummary[], overlayCountByScopeId: Map<string, number> = new Map()): ProjectScopeSummary[] {
  return scopes.filter((scope) => isActionablePendingScope(scope, overlayCountByScopeId.get(scope.id) ?? 0));
}

export function formatScopeOriginLabel(scope: ProjectScopeSummary): string {
  if (scope.owner.kind === 'agency_task') {
    return `Task · ${scope.owner.taskId.slice(0, 8)}`;
  }
  if (scope.owner.kind === 'agent_run') {
    return `Chat · ${scope.owner.conversationId.slice(0, 8)}`;
  }
  return `Terminal · ${scope.owner.terminalSessionId.slice(0, 8)}`;
}

export function formatScopePanelTitle(scope: ProjectScopeSummary): string {
  const origin = formatScopeOriginLabel(scope);
  if (scope.label.trim()) return `${scope.label} (${origin})`;
  return origin;
}
