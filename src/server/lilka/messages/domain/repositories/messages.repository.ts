import { type DeepPartial } from 'typeorm';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import type { AssistantGenerationResult, ParsedUserPrompt, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { MessageEntity } from '../entities/message.entity';

export type MessageHistoryCursor = { createdAt: string; id: string };
export type PresentedHistoryMessage = MessageEntity & { presentation?: { detailAvailable: true; originalBytes: number; reason: 'page-budget' } };
export type MessageHistoryPage = { messages: PresentedHistoryMessage[]; nextCursor: MessageHistoryCursor | null };
export type MessageStoredField = 'content' | 'input' | 'output' | 'streamParts' | 'providerMetadata';
export type MessageFieldRange = {
  field: MessageStoredField;
  offset: number;
  nextOffset: number | null;
  totalCharacters: number;
  text: string;
  offsetUnit: 'unicode-code-points';
};
export type InterruptedAssistantPersistence = {
  id: UUID;
  lifecycleStatus: 'completed' | 'failed' | 'cancelled';
  executionId: string | null;
  modelCallId: string | null;
  at: Date;
};
export abstract class MessagesRepository {
  abstract hasConversationMessages(conversationId: UUID): Promise<boolean>;
  abstract findContextMessageById(id: UUID, owner: ContextSourceOwner): Promise<MessageEntity>;
  abstract hasActiveContextMessage(conversationId: UUID, messageId: UUID): Promise<boolean>;
  abstract findHistoryPageByTaskId(taskId: UUID, input?: { before?: MessageHistoryCursor; limit?: number; search?: string }): Promise<MessageHistoryPage>;
  abstract getTaskStoredFieldRange(taskId: UUID, messageId: UUID, field: MessageStoredField, offset?: number, limitBytes?: number): Promise<MessageFieldRange>;
  abstract findBoundedTaskDetail(taskId: UUID, messageId: UUID): Promise<MessageEntity>;
  abstract iterateDurableHistory(conversationId: UUID): AsyncGenerator<MessageEntity>;
  async visitDurableMessageJournalParts(
    conversationId: UUID,
    messageId: UUID,
    consume: (part: StoredStreamPart) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    throw new Error('JOURNAL_EXPORT_NOT_IMPLEMENTED');
  }
  abstract getStoredFieldRange(
    conversationId: UUID,
    messageId: UUID,
    field: MessageStoredField,
    offset?: number,
    limitBytes?: number,
  ): Promise<MessageFieldRange>;
  abstract findBoundedDetail(conversationId: UUID, messageId: UUID): Promise<MessageEntity>;
  abstract countUserMessages(conversationId: UUID, excludedMessageId?: UUID): Promise<number>;
  abstract findHistoryPageByConversationId(
    conversationId: UUID,
    input?: { before?: MessageHistoryCursor; limit?: number; search?: string },
  ): Promise<MessageHistoryPage>;
  abstract findCanonicalHistoryByConversationId(conversationId: UUID, owner: ContextSourceOwner): Promise<MessageEntity[]>;
  abstract hasSupersededMessages(conversationId: UUID, messageIds: string[]): Promise<boolean>;
  abstract findById(id: UUID): Promise<MessageEntity>;
  abstract findAssistantByGenerationRunId(runId: string): Promise<MessageEntity | null>;
  abstract findHistoryByTaskId(taskId: UUID): Promise<MessageEntity[]>;
  abstract findHistoryByConversationId(conversationId: UUID, owner: ContextSourceOwner): Promise<MessageEntity[]>;
  abstract findContextHistoryByConversationId(conversationId: UUID, owner: ContextSourceOwner): Promise<MessageEntity[]>;
  abstract createUserConversationMessage(
    conversationId: UUID,
    prompt: ParsedUserPrompt[],
    actorUserId?: UUID | null,
    generationRunId?: string,
    authorName?: string | null,
  ): Promise<MessageEntity>;
  abstract createAssistantConversationMessage(
    conversationId: UUID,
    result: AssistantGenerationResult,
    actorUserId?: UUID | null,
    generationRunId?: string,
    interrupted?: InterruptedAssistantPersistence,
  ): Promise<MessageEntity>;
  abstract createUserTaskMessage(
    taskId: UUID,
    stepId: UUID | null,
    prompt: ParsedUserPrompt[],
    actorUserId?: UUID | null,
    authorName?: string | null,
  ): Promise<MessageEntity>;
  abstract createAssistantTaskMessage(
    taskId: UUID,
    stepId: UUID | null,
    result: AssistantGenerationResult,
    actorUserId?: UUID | null,
    terminal?: InterruptedAssistantPersistence,
  ): Promise<MessageEntity>;
  abstract updateMessage(id: UUID, data: DeepPartial<MessageEntity>): Promise<MessageEntity>;
  abstract deleteConversationMessagesFrom(message: MessageEntity): Promise<number>;
  abstract supersedeConversationMessages(ids: UUID[], reason: string, supersessionReason: string): Promise<number>;
  abstract markMessagesExcludedFromContext(ids: UUID[], reason: string): Promise<void>;
}
