import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

const PROJECT_CONVERSATIONS_STALE_TIME_MS = 15_000;

/**
 * useProjectConversations — bridge hook that fetches conversations
 * filtered by `projectId` via `conversationRouter.queryConversations`.
 *
 * When `projectId` is provided, only conversations belonging to that
 * project are returned (server-side filter). Without an active project,
 * the query stays disabled to avoid duplicating the global chat sidebar fetch.
 */
export function useProjectConversations(projectId?: string | null) {
  const list = trpc.conversationRouter.queryConversations.useQuery(
    { projectId: projectId ?? '' },
    {
      enabled: Boolean(projectId),
      staleTime: PROJECT_CONVERSATIONS_STALE_TIME_MS,
      placeholderData: (previous) => previous,
    },
  );

  const conversations = useMemo(() => (projectId ? ((list.data ?? []) as unknown as ConversationListItemResponse[]) : []), [list.data, projectId]);

  return {
    conversations,
    isLoading: list.isLoading,
    isFetching: list.isFetching,
    isError: list.isError,
    error: list.error,
    refetch: list.refetch,
  };
}

export type UseProjectConversationsReturn = ReturnType<typeof useProjectConversations>;
