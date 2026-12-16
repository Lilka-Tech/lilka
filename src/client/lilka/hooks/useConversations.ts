import { useMemo } from 'react';
import { projectSyncOrchestrator } from '@/client/lilka/features/projects/sync/ProjectSyncOrchestrator';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse, ConversationSurfaceInput } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

const CODE_CONVERSATION_TITLE = 'Code workspace';
const COWORK_CONVERSATION_TITLES = new Set([uiText('hooks.organize.folder.fa018e'), uiText('hooks.organize.downloads.132ea8')]);
const CONVERSATIONS_STALE_TIME_MS = 15_000;

type ConversationSurfaceFilter = ConversationSurfaceInput | 'all';

function inferConversationSurface(conversation: ConversationListItemResponse): ConversationSurfaceInput {
  if (conversation.title === CODE_CONVERSATION_TITLE) return 'code';
  if (COWORK_CONVERSATION_TITLES.has(conversation.title)) return 'cowork';
  return conversation.surface ?? 'chat';
}

/**
 * useConversations — bridge hook around `conversationRouter` (created by BE-A,
 * Round 1/D3). Exposes the sidebar list and the create / update / delete /
 * importMarkdown mutations with auto-invalidation, so consumers don't have to
 * wire `utils.conversationRouter.queryConversations.invalidate()` themselves.
 */
export function useConversations(options: { surface?: ConversationSurfaceFilter; scope?: 'all' | 'home'; enabled?: boolean } = {}) {
  const utils = trpc.useUtils();
  const queryInput = options.scope ? { scope: options.scope } : {};
  const list = trpc.conversationRouter.queryConversations.useQuery(queryInput, {
    enabled: options.enabled !== false,
    staleTime: CONVERSATIONS_STALE_TIME_MS,
    placeholderData: (previous) => previous,
  });
  const surface = options.surface ?? 'all';

  const invalidate = () => utils.conversationRouter.queryConversations.invalidate();

  const markConversationProjectDirty = (conversation?: { projectId?: string | null }) => {
    if (conversation?.projectId) {
      projectSyncOrchestrator.markDirtyAndSchedule(conversation.projectId);
    }
  };

  const create = trpc.conversationRouter.createConversation.useMutation({
    onSuccess: (conversation) => {
      invalidate();
      markConversationProjectDirty(conversation);
    },
  });
  const importMarkdown = trpc.conversationRouter.importConversationMarkdown.useMutation({
    onSuccess: (conversation) => {
      invalidate();
      markConversationProjectDirty(conversation);
    },
  });
  const update = trpc.conversationRouter.updateConversation.useMutation({
    onSuccess: (conversation) => {
      invalidate();
      void utils.conversationRouter.queryConversationById.invalidate({ id: conversation.id });
      markConversationProjectDirty(conversation);
    },
  });
  const remove = trpc.conversationRouter.deleteConversation.useMutation({
    onSuccess: invalidate,
  });

  const conversations = useMemo(() => {
    const data = (list.data ?? []) as unknown as ConversationListItemResponse[];
    if (surface === 'all') return data;
    return data.filter((conversation) => inferConversationSurface(conversation) === surface);
  }, [list.data, surface]);

  return {
    conversations,
    isLoading: list.isLoading,
    isFetching: list.isFetching,
    isError: list.isError,
    error: list.error,
    refetch: list.refetch,
    create,
    importMarkdown,
    update,
    remove,
  };
}

export type UseConversationsReturn = ReturnType<typeof useConversations>;
