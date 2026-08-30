import type { CoworkCategory } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';

export type CoworkDeepLinkState = {
  category: CoworkCategory;
  selectedConversationId: string | null;
  selectedTaskId: string | null;
};

type SearchParamsLike = { get: (key: string) => string | null };

export function readCoworkDeepLink(searchParams: SearchParamsLike): CoworkDeepLinkState {
  const taskId = searchParams.get('taskId');
  const conversationId = searchParams.get('conversationId');
  if (searchParams.get('view') === 'changes') return { category: 'changes', selectedConversationId: null, selectedTaskId: null };
  if (taskId) {
    return { category: 'tasks', selectedConversationId: null, selectedTaskId: taskId };
  }
  if (conversationId) {
    return { category: 'chat', selectedConversationId: conversationId, selectedTaskId: null };
  }
  return { category: 'chat', selectedConversationId: null, selectedTaskId: null };
}
