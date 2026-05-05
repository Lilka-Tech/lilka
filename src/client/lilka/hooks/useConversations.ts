import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import type { ConversationSurfaceInput } from '@/server/lilka/conversations/domain/dtos/conversation.dto';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';

const CODE_CONVERSATION_TITLE = 'Code workspace';
const COWORK_CONVERSATION_TITLES = new Set(['Organizar pasta', 'Organizar Downloads']);
const CONVERSATIONS_STALE_TIME_MS = 15_000;

type ConversationSurfaceFilter = ConversationSurfaceInput | 'all';

function inferConversationSurface(conversation: ConversationListItemResponse): ConversationSurfaceInput {
  if (conversation.title === CODE_CONVERSATION_TITLE) return 'code';
  if (COWORK_CONVERSATION_TITLES.has(conversation.title)) return 'cowork';
  return conversation.surface ?? 'chat';
}

/**
 * useConversations — bridge hook around `conversationRouter` (created by BE-A,
 * Round 1/D3). Exposes the sidebar list and the create / update / delete
 * mutations with auto-invalidation, so consumers don't have to wire
 * `utils.conversationRouter.queryConversations.invalidate()` themselves.
 */
export function useConversations(options: { surface?: ConversationSurfaceFilter } = {}) {
  const utils = trpc.useUtils();
  const list = trpc.conversationRouter.queryConversations.useQuery({}, { staleTime: CONVERSATIONS_STALE_TIME_MS });
  const surface = options.surface ?? 'all';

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

  const conversations = useMemo(() => {
    const data = list.data ?? [];
    if (surface === 'all') return data;
    return data.filter((conversation) => inferConversationSurface(conversation) === surface);
  }, [list.data, surface]);

  return {
    conversations,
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
