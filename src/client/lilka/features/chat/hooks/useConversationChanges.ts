import { trpc } from '@/client/lilka/service';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';
import { useProjectChanges } from '../../change-scopes/hooks/useProjectChanges';
import type { BundlePromotionStatus } from '../components/ChangesPanel/ChangesPanel';

export interface ConversationChangesLineage {
  id: string;
  status: string;
  pendingFeedback: boolean;
  promotionEligibleAt?: Date | string | null;
  promotionError?: string | null;
  promotedRevisionId?: string | null;
}

export interface UseConversationChangesOptions {
  conversationId: string | null;
  projectId: string | null;
  taskId?: string | null;
  enabled?: boolean;
}

export interface UseConversationChangesResult {
  changes: FileChangeEntry[];
  version: 1 | null;
  revisionId: string | null;
  diffVersion: string | null;
  scopeId: string | null;
  snapshotId: string | null;
  changeVersion: number | null;
  freshness: 'live' | 'reconciling' | 'stale' | 'failed' | null;
  repositories: Array<{
    repositoryId: string;
    repositoryRelativePath: string;
    freshness: 'live' | 'reconciling' | 'stale' | 'failed';
    statusReason: string | null;
  }>;
  lineage: ConversationChangesLineage | null;
  promotion: BundlePromotionStatus | null;
  readOnly: boolean;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
}

export function selectConversationChangesSource(
  hasScope: boolean,
  scopeData: { changes: FileChangeEntry[]; snapshotId: string | null } | null | undefined,
  legacyData: { changes: FileChangeEntry[]; revisionId: string | null; diffVersion: string } | null | undefined,
) {
  return hasScope
    ? {
        changes: scopeData?.changes ?? [],
        revisionId: scopeData?.snapshotId ?? null,
        diffVersion: scopeData?.snapshotId ?? null,
      }
    : {
        changes: legacyData?.changes ?? [],
        revisionId: legacyData?.revisionId ?? null,
        diffVersion: legacyData?.diffVersion ?? null,
      };
}

/** Resolves task or direct-agent ownership while retaining legacy promotion metadata during migration. */
export function useConversationChanges({ conversationId, projectId, taskId, enabled = true }: UseConversationChangesOptions): UseConversationChangesResult {
  const shouldFetch = enabled && Boolean(conversationId) && Boolean(projectId);
  const projectChanges = useProjectChanges(projectId, shouldFetch);
  const scope =
    projectChanges.data?.scopes.find((candidate) =>
      taskId
        ? candidate.owner.kind === 'agency_task' && candidate.owner.taskId === taskId
        : candidate.owner.kind === 'agent_run' && candidate.owner.conversationId === conversationId,
    ) ?? null;
  const scopeDiff = trpc.changeScopeRouter.queryChangeScopeDiff.useQuery(
    { scopeId: scope?.id ?? '' },
    { enabled: shouldFetch && Boolean(scope?.id), staleTime: 1_000 },
  );
  const legacy = trpc.conversationChangesRouter.queryConversationChanges.useQuery(
    { conversationId: conversationId ?? '', projectId: projectId ?? '' },
    { enabled: shouldFetch && !projectChanges.isLoading && !scope, staleTime: 5_000, refetchInterval: false },
  );
  const promotion = trpc.workspaceLineageRouter.queryTaskBundlePromotion.useQuery(
    { taskId: taskId ?? '' },
    { enabled: shouldFetch && Boolean(taskId), staleTime: 1_000, refetchInterval: taskId ? 5_000 : false },
  );
  const useScope = Boolean(scope);
  const errorValue = projectChanges.error ?? (useScope ? scopeDiff.error : legacy.error);
  const selectedSource = selectConversationChangesSource(useScope, scopeDiff.data, legacy.data);

  return {
    changes: selectedSource.changes,
    version: 1,
    // Repository snapshots are immutable review identities while a composite
    // revision set is being finalized. Legacy single-repo revisions retain
    // precedence for compatibility.
    revisionId: selectedSource.revisionId,
    diffVersion: selectedSource.diffVersion,
    scopeId: scope?.id ?? null,
    snapshotId: scopeDiff.data?.snapshotId ?? scope?.snapshotId ?? null,
    changeVersion: scopeDiff.data?.changeVersion ?? scope?.changeVersion ?? null,
    freshness: scopeDiff.data?.freshness ?? scope?.freshness ?? null,
    repositories: scopeDiff.data?.repositories ?? [],
    lineage: useScope ? null : (legacy.data?.lineage ?? null),
    promotion: promotion.data ?? null,
    readOnly: scopeDiff.data?.readOnly ?? scope?.readOnly ?? false,
    isLoading: shouldFetch && (projectChanges.isLoading || (useScope ? scopeDiff.isLoading : legacy.isLoading)),
    error: errorValue ? (errorValue instanceof Error ? errorValue : new Error(String(errorValue))) : null,
    refetch: () => {
      void projectChanges.refetch();
      void scopeDiff.refetch();
      void legacy.refetch();
      void promotion.refetch();
    },
  };
}
