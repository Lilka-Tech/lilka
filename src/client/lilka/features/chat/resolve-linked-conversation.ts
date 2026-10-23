/** Resolve a direct conversation link without adding child chats to the root index. */
export function resolveLinkedConversation<T extends { id: string; projectId?: string | null; kind: string; surface?: string | null }>(
  selectedId: string | null,
  projectId: string | null | undefined,
  conversation: T | null | undefined,
): T | null {
  if (!selectedId || conversation?.id !== selectedId) return null;
  if (projectId && conversation.projectId !== projectId) return null;
  if (conversation.kind === 'agency' || (conversation.surface ?? 'chat') !== 'chat') return null;
  return conversation;
}

export function shouldWaitForLinkedConversation(input: {
  activeId: string | null;
  routeId: string | null;
  enabled: boolean;
  pending: boolean;
  fetching: boolean;
}): boolean {
  if (input.routeId && input.routeId !== input.activeId) return true;
  return input.enabled && (input.pending || input.fetching);
}
