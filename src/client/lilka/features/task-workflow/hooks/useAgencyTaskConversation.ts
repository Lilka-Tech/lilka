import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { findAgencyConversationByTaskId, type TaskLike, taskLabel } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { projectAgencyTaskPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

type AgencyRef = { id: string; name: string };

export interface UseAgencyTaskConversationOptions {
  projectId: string;
  agencies: AgencyRef[];
  conversations: ConversationListItemResponse[];
}

export function useAgencyTaskConversation({ projectId, agencies, conversations }: UseAgencyTaskConversationOptions) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const create = trpc.conversationRouter.createConversation.useMutation({
    onSuccess: () => {
      void utils.conversationRouter.queryConversations.invalidate({ projectId });
    },
  });

  const openConversationInChat = useCallback(
    (conversationId: string) => {
      const conversation = conversations.find((item) => item.id === conversationId);
      if (conversation?.kind === ConversationKind.AGENCY && conversation.targetId && conversation.linkedTaskId) {
        navigate(projectAgencyTaskPath(projectId, conversation.targetId, conversation.linkedTaskId));
        return;
      }
      navigate(`/projects/${projectId}/broker?conversation=${encodeURIComponent(conversationId)}`);
    },
    [conversations, navigate, projectId],
  );

  const ensureConversationForTask = useCallback(
    async (agencyId: string, task: TaskLike): Promise<string> => {
      const existing = findAgencyConversationByTaskId(conversations, task.id);
      if (existing) return existing.id;

      const agency = agencies.find((item) => item.id === agencyId);
      const created = await create.mutateAsync({
        kind: ConversationKind.AGENCY,
        surface: ConversationSurface.CHAT,
        targetId: agencyId,
        targetName: agency?.name ?? 'Agência',
        title: taskLabel(task, agency?.name ?? 'Agência'),
        linkedTaskId: task.id,
        projectId,
      });
      return created.id;
    },
    [agencies, conversations, create, projectId],
  );

  const openTaskInChat = useCallback(
    async (agencyId: string, task: TaskLike) => {
      const conversationId = await ensureConversationForTask(agencyId, task);
      openConversationInChat(conversationId);
    },
    [ensureConversationForTask, openConversationInChat],
  );

  const createTaskConversation = useCallback(
    async (agencyId: string, task: TaskLike) => {
      const conversationId = await ensureConversationForTask(agencyId, task);
      return conversationId;
    },
    [ensureConversationForTask],
  );

  return {
    openTaskInChat,
    openConversationInChat,
    createTaskConversation,
    isCreatingConversation: create.isPending,
  };
}
