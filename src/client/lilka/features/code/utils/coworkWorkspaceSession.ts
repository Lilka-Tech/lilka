import type { CoworkCategory } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';

export function buildCoworkWorkspaceSessionKey(input: {
  category: CoworkCategory;
  taskId: string | null;
  conversationId: string | null;
}): string {
  return `${input.category}:${input.taskId ?? ''}:${input.conversationId ?? ''}`;
}

/** Returns true when Cowork workspace UI state should reset (not on first mount). */
export function coworkWorkspaceSessionShouldReset(previousKey: string | null, nextKey: string): boolean {
  if (previousKey === null) return false;
  return previousKey !== nextKey;
}
