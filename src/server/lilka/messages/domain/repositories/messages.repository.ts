import { type DeepPartial } from 'typeorm';
import type { AssistantGenerationResult, ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { MessageEntity } from '../entities/message.entity';

export abstract class MessagesRepository {
  abstract findById(id: UUID): Promise<MessageEntity>;
  abstract findHistoryByTaskId(taskId: UUID): Promise<MessageEntity[]>;
  abstract findHistoryByConversationId(conversationId: UUID): Promise<MessageEntity[]>;
  abstract findContextHistoryByConversationId(conversationId: UUID): Promise<MessageEntity[]>;
  abstract createUserConversationMessage(
    conversationId: UUID,
    prompt: ParsedUserPrompt[],
    actorUserId?: UUID | null,
    generationRunId?: string,
  ): Promise<MessageEntity>;
  abstract createAssistantConversationMessage(conversationId: UUID, result: AssistantGenerationResult, actorUserId?: UUID | null): Promise<MessageEntity>;
  abstract createUserTaskMessage(taskId: UUID, stepId: UUID | null, prompt: ParsedUserPrompt[], actorUserId?: UUID | null): Promise<MessageEntity>;
  abstract createAssistantTaskMessage(taskId: UUID, stepId: UUID | null, result: AssistantGenerationResult, actorUserId?: UUID | null): Promise<MessageEntity>;
  abstract updateMessage(id: UUID, data: DeepPartial<MessageEntity>): Promise<MessageEntity>;
  abstract deleteConversationMessagesFrom(message: MessageEntity): Promise<number>;
  abstract markMessagesExcludedFromContext(ids: UUID[], reason: string): Promise<void>;
  /** Copies the source conversation's non-excluded messages into the target
   * conversation, preserving role/content/parts/order. Used to seed a side
   * chat with a snapshot of its parent's context at creation time. */
  abstract cloneContextHistoryInto(sourceConversationId: UUID, targetConversationId: UUID): Promise<number>;
}
