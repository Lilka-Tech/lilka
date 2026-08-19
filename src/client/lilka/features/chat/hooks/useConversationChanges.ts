import { trpc } from '@/client/lilka/service';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

export interface UseConversationChangesOptions {
  conversationId: string | null;
  projectId: string | null;
  enabled?: boolean;
}

export interface UseConversationChangesResult {
  changes: FileChangeEntry[];
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
}

/**
 * Hook that fetches and subscribes to file changes for a conversation.
 * Uses the conversation's baselineSha to compute diffs against the current workspace state.
 *
 * Polls every 10 seconds when enabled to pick up new changes (subscription is future work).
 */
export function useConversationChanges({ conversationId, projectId, enabled = true }: UseConversationChangesOptions): UseConversationChangesResult {
  const shouldFetch = enabled && Boolean(conversationId) && Boolean(projectId);

  const query = trpc.conversationChangesRouter.queryConversationChanges.useQuery(
    { conversationId: conversationId ?? '', projectId: projectId ?? '' },
    {
      enabled: shouldFetch,
      refetchInterval: 10_000,
      refetchIntervalInBackground: false,
      staleTime: 5_000,
    },
  );

  const changes = (query.data ?? []) as FileChangeEntry[];
  const isLoading = query.isLoading && shouldFetch;
  const error = query.error ? (query.error instanceof Error ? query.error : new Error(String(query.error))) : null;

  return {
    changes,
    isLoading,
    error,
    refetch: () => void query.refetch(),
  };
}
