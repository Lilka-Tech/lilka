import type { ConversationTransition } from '@/server/shared/types/conversation-transition.type';
import type { ConversationEntity } from '../entities/conversation.entity';

export function toConversationResponse(
  conversation: ConversationEntity,
  extras: {
    contextCheckpoints?: Array<Record<string, unknown>>;
    transitions?: ConversationTransition[];
  } = {},
) {
  const { transitionLog: _transitionLog, ...rest } = conversation;
  return {
    ...rest,
    contextCheckpoints: extras.contextCheckpoints ?? [],
    transitions: extras.transitions ?? [],
  };
}
