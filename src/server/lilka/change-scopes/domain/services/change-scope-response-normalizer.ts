import type { ChangeScopeEntity } from '../entities/change-scope.entity';
import type { WorkspaceLeaseEntity } from '../entities/workspace-lease.entity';
import { ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus } from '../enums/change-scope.enum';
import { isScopeIntegrated } from './change-scope-integration';

type ChangeScopeOwner = NonNullable<ReturnType<typeof buildChangeScopeOwner>>;

export type ChangeScopeSummaryLike = {
  id: string;
  owner: ChangeScopeOwner;
  status: ChangeScopeStatus;
  pendingFeedback: boolean;
  fileCount: number;
  lastMeaningfulActivityAt: Date;
  integratedAt?: Date | null;
};

const STATUS_PRECEDENCE: Partial<Record<ChangeScopeStatus, number>> = {
  [ChangeScopeStatus.REVIEW_PENDING]: 80,
  [ChangeScopeStatus.CONFLICTED]: 75,
  [ChangeScopeStatus.INTEGRATION_PENDING]: 70,
  [ChangeScopeStatus.INTEGRATING]: 65,
  [ChangeScopeStatus.ACTIVE]: 60,
  [ChangeScopeStatus.PREPARING]: 55,
  [ChangeScopeStatus.QUIESCENT]: 50,
  [ChangeScopeStatus.FAILED]: 30,
  [ChangeScopeStatus.ABANDONED]: 20,
  [ChangeScopeStatus.INTEGRATED]: 10,
};

const VALID_STATUSES = new Set<string>(Object.values(ChangeScopeStatus));
const VALID_FRESHNESS = new Set<string>(Object.values(ChangeScopeFreshness));

/** Keeps list responses schema-safe when simple-array columns deserialize unexpectedly. */
export function normalizeChangedFiles(value: string[] | string | null | undefined): string[] {
  if (Array.isArray(value)) return value.filter((file): file is string => typeof file === 'string' && file.length > 0);
  if (typeof value === 'string' && value.length > 0)
    return value
      .split(',')
      .map((file) => file.trim())
      .filter(Boolean);
  return [];
}

export function buildChangeScopeOwner(scope: ChangeScopeEntity) {
  if (scope.ownerKind === ChangeScopeOwnerKind.AGENCY_TASK) {
    const taskId = scope.taskId?.trim();
    if (!taskId) return null;
    return { kind: ChangeScopeOwnerKind.AGENCY_TASK as const, taskId };
  }
  if (scope.ownerKind === ChangeScopeOwnerKind.AGENT_RUN) {
    const agentId = scope.agentId?.trim();
    const conversationId = scope.conversationId?.trim();
    const generationRunId = scope.generationRunId?.trim();
    if (!agentId || !conversationId || !generationRunId) return null;
    return {
      kind: ChangeScopeOwnerKind.AGENT_RUN as const,
      agentId,
      conversationId,
      generationRunId,
    };
  }
  if (scope.ownerKind === ChangeScopeOwnerKind.USER_TERMINAL) {
    const terminalSessionId = scope.terminalSessionId?.trim();
    return terminalSessionId ? { kind: ChangeScopeOwnerKind.USER_TERMINAL as const, terminalSessionId } : null;
  }
  return null;
}

export function normalizeScopeStatus(status: string): ChangeScopeStatus | null {
  return VALID_STATUSES.has(status) ? (status as ChangeScopeStatus) : null;
}

export function normalizeScopeFreshness(freshness: string): ChangeScopeFreshness | null {
  return VALID_FRESHNESS.has(freshness) ? (freshness as ChangeScopeFreshness) : null;
}

export function normalizeActiveAgents(leases: WorkspaceLeaseEntity[]) {
  return leases.flatMap((lease) => {
    const agentId = lease.agentId?.trim();
    const executionId = lease.executionId?.trim();
    if (!agentId || !executionId) return [];
    const stepId = lease.stepId?.trim();
    return [{ agentId, stepId: stepId || null, executionId }];
  });
}

export function changeScopeOwnerKey(owner: ChangeScopeOwner): string {
  if (owner.kind === ChangeScopeOwnerKind.AGENCY_TASK) return `task:${owner.taskId}`;
  if (owner.kind === ChangeScopeOwnerKind.USER_TERMINAL) return `terminal:${owner.terminalSessionId}`;
  return `conversation:${owner.conversationId}`;
}

/** Picks the scope that should represent a chat/task when legacy rows created duplicate workspaces. */
export function compareChangeScopePrecedence<T extends ChangeScopeSummaryLike>(left: T, right: T): number {
  const leftIntegrated = isScopeIntegrated(left);
  const rightIntegrated = isScopeIntegrated(right);
  if (leftIntegrated !== rightIntegrated) return leftIntegrated ? -1 : 1;
  if (left.pendingFeedback !== right.pendingFeedback) return left.pendingFeedback ? 1 : -1;
  const statusDelta = (STATUS_PRECEDENCE[left.status] ?? 0) - (STATUS_PRECEDENCE[right.status] ?? 0);
  if (statusDelta !== 0) return statusDelta;
  if (left.fileCount !== right.fileCount) return left.fileCount - right.fileCount;
  return left.lastMeaningfulActivityAt.getTime() - right.lastMeaningfulActivityAt.getTime();
}

export function dedupeChangeScopeSummariesByOwner<T extends ChangeScopeSummaryLike>(summaries: T[]): T[] {
  const bestByOwner = new Map<string, T>();
  for (const summary of summaries) {
    const key = changeScopeOwnerKey(summary.owner);
    const existing = bestByOwner.get(key);
    if (!existing || compareChangeScopePrecedence(summary, existing) > 0) {
      bestByOwner.set(key, summary);
    }
  }
  return [...bestByOwner.values()].sort((left, right) => right.lastMeaningfulActivityAt.getTime() - left.lastMeaningfulActivityAt.getTime());
}
