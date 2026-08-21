import { trpc } from '@/client/lilka/service';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';
import { useProjectChanges } from '../../change-scopes/hooks/useProjectChanges';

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
  lineage: ConversationChangesLineage | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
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
    { enabled: shouldFetch, staleTime: 5_000, refetchInterval: false },
  );
  const errorValue = projectChanges.error ?? scopeDiff.error ?? legacy.error;

  return {
    changes: scopeDiff.data?.changes ?? [],
    version: 1,
    revisionId: legacy.data?.revisionId ?? null,
    diffVersion: legacy.data?.diffVersion ?? null,
    scopeId: scope?.id ?? null,
    snapshotId: scopeDiff.data?.snapshotId ?? scope?.snapshotId ?? null,
    changeVersion: scopeDiff.data?.changeVersion ?? scope?.changeVersion ?? null,
    freshness: scopeDiff.data?.freshness ?? scope?.freshness ?? null,
    lineage: legacy.data?.lineage ?? null,
    isLoading: shouldFetch && (projectChanges.isLoading || legacy.isLoading || (Boolean(scope) && scopeDiff.isLoading)),
    error: errorValue ? (errorValue instanceof Error ? errorValue : new Error(String(errorValue))) : null,
    refetch: () => {
      void projectChanges.refetch();
      void scopeDiff.refetch();
      void legacy.refetch();
    },
  };
}
