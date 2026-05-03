import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';

/**
 * useProjectConversations — bridge hook that fetches conversations
 * filtered by `projectId` via `conversationRouter.queryConversations`.
 *
 * When `projectId` is provided, only conversations belonging to that
 * project are returned (server-side filter). When `projectId` is
 * undefined or null, all conversations are returned.
 */
export function useProjectConversations(projectId?: string | null) {
  const list = trpc.conversationRouter.queryConversations.useQuery(projectId ? { projectId } : {});

  const conversations = useMemo(() => list.data ?? [], [list.data]);

  return {
    conversations,
    isLoading: list.isLoading,
    isError: list.isError,
    error: list.error,
    refetch: list.refetch,
  };
}

export type UseProjectConversationsReturn = ReturnType<typeof useProjectConversations>;
