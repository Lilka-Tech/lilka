import { t as uiText } from '@/client/lilka/i18n';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

type ConversationTitleInput = Pick<ConversationListItemResponse, 'title'>;
type ConversationPickInput = ConversationTitleInput & Pick<ConversationListItemResponse, 'id'>;

const PLACEHOLDER_TITLES = new Set(['nova conversa', uiText('components.untitled.a36854'), uiText('components.untitled.conversation.ec33ae')]);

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
  return uiText('components.empty.fd307e');
}

export function pickPreferredConversation<T extends ConversationPickInput>(conversations: T[]): T | null {
  if (conversations.length === 0) return null;
  return conversations.find((conversation) => !isPlaceholderConversation(conversation)) ?? null;
}

export function executorKindLabel(kind: ConversationListItemResponse['kind']): string {
  return kind === 'agency' ? uiText('components.agency.0a20ba') : uiText('components.agent.354b2d');
}
