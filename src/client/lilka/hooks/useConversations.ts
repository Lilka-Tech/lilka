import { trpc } from '@/client/lilka/service';

/**
 * useConversations — bridge hook around `conversationRouter` (created by BE-A,
 * Round 1/D3). Exposes the sidebar list and the create / update / delete
 * mutations with auto-invalidation, so consumers don't have to wire
 * `utils.conversationRouter.queryConversations.invalidate()` themselves.
 */
export function useConversations() {
  const utils = trpc.useUtils();
  const list = trpc.conversationRouter.queryConversations.useQuery();

  const invalidate = () => utils.conversationRouter.queryConversations.invalidate();

  const create = trpc.conversationRouter.createConversation.useMutation({
    onSuccess: invalidate,
  });
  const update = trpc.conversationRouter.updateConversation.useMutation({
    onSuccess: invalidate,
  });
  const remove = trpc.conversationRouter.deleteConversation.useMutation({
    onSuccess: invalidate,
  });

  return {
    conversations: list.data ?? [],
    isLoading: list.isLoading,
    isError: list.isError,
    error: list.error,
    refetch: list.refetch,
    create,
    update,
    remove,
  };
}

export type UseConversationsReturn = ReturnType<typeof useConversations>;
