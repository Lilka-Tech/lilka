import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import type {
  AppendConversationTransitionInput,
  ConversationTransition,
} from '@/server/shared/types/conversation-transition.type';
import type { ConversationEntity } from '../entities/conversation.entity';

@Injectable()
export class ConversationTransitionService {
  list(conversation: ConversationEntity): ConversationTransition[] {
    const raw = conversation.transitionLog;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((entry): entry is ConversationTransition => Boolean(entry && typeof entry === 'object' && typeof entry.id === 'string'))
      .map((entry) => ({
        ...entry,
        createdAt: entry.createdAt instanceof Date ? entry.createdAt : new Date(entry.createdAt),
      }))
      .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
  }

  append(
    conversation: ConversationEntity,
    input: AppendConversationTransitionInput,
    messages: MessageEntity[] = conversation.messages ?? [],
  ): ConversationTransition[] {
    const afterMessageId = input.afterMessageId ?? messages.at(-1)?.id ?? null;
    const next: ConversationTransition = {
      id: randomUUID(),
      kind: input.kind,
      from: input.from.trim(),
      to: input.to.trim(),
      createdAt: new Date(),
      afterMessageId,
      providerType: input.providerType,
      reason: input.reason?.trim() || undefined,
    };
    return [...this.list(conversation), next];
  }
}
