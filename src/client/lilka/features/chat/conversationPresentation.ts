import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export const DRAFT_CONVERSATION_ID = '__draft__';

type ConversationTitleInput = Pick<ConversationListItemResponse, 'title'>;
type ConversationPickInput = ConversationTitleInput & Pick<ConversationListItemResponse, 'id'>;

const PLACEHOLDER_TITLES = new Set(['nova conversa', 'nova meta', 'sem título', 'conversa sem título']);

/** Titles created before the first message or by harness shortcuts. */
export function isPlaceholderConversation(conversation: ConversationTitleInput): boolean {
  const title = conversation.title.trim();
  if (!title) return true;
  if (PLACEHOLDER_TITLES.has(title.toLowerCase())) return true;
  if (/^chat com /i.test(title)) return true;
  return false;
}

export function placeholderStatusLabel(conversation: ConversationTitleInput): string | null {
  if (!isPlaceholderConversation(conversation)) return null;
  const normalized = conversation.title.trim().toLowerCase();
  if (normalized === 'nova meta') return 'Meta';
  return 'Vazia';
}

export function pickPreferredConversation<T extends ConversationPickInput>(conversations: T[]): T | null {
  if (conversations.length === 0) return null;
  return conversations.find((conversation) => !isPlaceholderConversation(conversation)) ?? null;
}

export function executorKindLabel(kind: ConversationListItemResponse['kind']): string {
  return kind === 'agency' ? 'Agência' : 'Agente';
}
