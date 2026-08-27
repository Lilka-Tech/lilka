import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, In, MoreThanOrEqual, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { ConversationWorkspaceSegmentRepository } from '@/server/lilka/workspace-lineages/domain/repositories/conversation-workspace-segment.repository';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { AssistantGenerationResult, ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { MessageEntity } from '../../domain/entities/message.entity';
import { MessagesRepository } from '../../domain/repositories/messages.repository';

@Injectable()
export class MessagesRepositoryAdapter implements MessagesRepository {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    @InjectPinoLogger(MessagesRepository.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly segments?: ConversationWorkspaceSegmentRepository,
  ) {}

  async findById(id: UUID): Promise<MessageEntity> {
    this.logger.info(`Quering message by id: ${id}`);

    const result = await this.messageRepo.findOne({ where: { id } });

    if (!result) throw new NotFoundException(`Message not found: ${id}`);

    this.logger.info(`Found message: ${id}`);

    return result;
  }

  async findHistoryByTaskId(taskId: UUID): Promise<MessageEntity[]> {
    this.logger.info(`Quering history by task id: ${taskId}`);

    const result = await this.messageRepo.find({
      where: { task: { id: taskId } },
      order: { createdAt: 'ASC' },
    });

    this.logger.info(`Result: ${result.length}`);

    return result;
  }

  async findHistoryByConversationId(conversationId: UUID): Promise<MessageEntity[]> {
    this.logger.info(`Quering history by conversation id: ${conversationId}`);

    const result = await this.messageRepo.find({
      where: { conversationId: conversationId },
      order: { createdAt: 'DESC' },
    });

    this.logger.info(`Result: ${result.length}`);

    return result.reverse();
  }

  async findContextHistoryByConversationId(conversationId: UUID): Promise<MessageEntity[]> {
    this.logger.info(`Quering active context history by conversation id: ${conversationId}`);

    const result = await this.messageRepo.find({
      where: { conversationId, contextExcluded: false },
      order: { createdAt: 'DESC' },
    });

    this.logger.info(`Active context result: ${result.length}`);

    return result.reverse();
  }

  async createUserConversationMessage(conversationId: UUID, prompt: ParsedUserPrompt[]): Promise<MessageEntity> {
    this.logger.info(`Creating user conversation message: ${JSON.stringify({ conversationId, parts: prompt.length })}`);

    const acceptedAt = new Date();
    const workspaceSegmentId = (await this.segments?.active(conversationId))?.id ?? null;
    const result = await this.messageRepo.save({
      role: MessageRole.USER,
      content: prompt,
      input: this.stringifyPrompt(prompt),
      conversationId: conversationId,
      conversation: { id: conversationId },
      workspaceSegmentId,
      acceptedAt,
      lifecycleStatus: 'completed',
    });
    result.persistedAt = new Date();
    await this.messageRepo.update(result.id, { persistedAt: result.persistedAt });

    this.logger.info(`Created user conversation message: ${result.id}`);

    return result;
  }

  async createAssistantConversationMessage(conversationId: UUID, result: AssistantGenerationResult): Promise<MessageEntity> {
    const normalizedText = this.normalizeAssistantText(result.text);
    this.logger.info(
      `Creating assistant conversation message: ${JSON.stringify({ conversationId, textLength: normalizedText.length, streamParts: result.streamParts.length })}`,
    );

    const firstPartAt = this.streamBoundary(result.streamParts, 'first');
    const completedAt = this.streamBoundary(result.streamParts, 'last') ?? new Date();
    const workspaceSegmentId = (await this.segments?.active(conversationId))?.id ?? null;
    const message = await this.messageRepo.save({
      role: MessageRole.ASSISTANT,
      content: normalizedText,
      output: normalizedText,
      streamParts: result.streamParts,
      usage: result.usage,
      finishReason: result.finishReason,
      providerMetadata: result.providerMetadata,
      conversationId: conversationId,
      conversation: { id: conversationId },
      workspaceSegmentId,
      generationStartedAt: firstPartAt,
      firstPartAt,
      completedAt,
      lifecycleStatus: 'completed',
    });
    message.persistedAt = new Date();
    await this.messageRepo.update(message.id, { persistedAt: message.persistedAt });

    this.logger.info(`Message created: ${message.id}`);

    return message;
  }

  async createUserTaskMessage(taskId: UUID, stepId: UUID | null, prompt: ParsedUserPrompt[]): Promise<MessageEntity> {
    this.logger.info(`Creating user task message: ${JSON.stringify({ taskId, stepId, parts: prompt.length })}`);

    const acceptedAt = new Date();
    const result = await this.messageRepo.save({
      role: MessageRole.USER,
      content: prompt,
      input: this.stringifyPrompt(prompt),
      taskId,
      task: { id: taskId },
      stepId,
      ...(stepId ? { step: { id: stepId } } : {}),
      acceptedAt,
      lifecycleStatus: 'completed',
    });
    result.persistedAt = new Date();
    await this.messageRepo.update(result.id, { persistedAt: result.persistedAt });

    this.logger.info(`Created user task message: ${result.id}`);

    return result;
  }

  async createAssistantTaskMessage(taskId: UUID, stepId: UUID | null, result: AssistantGenerationResult): Promise<MessageEntity> {
    const normalizedText = this.normalizeAssistantText(result.text);
    this.logger.info(
      `Creating assistant task message: ${JSON.stringify({ taskId, stepId, textLength: normalizedText.length, streamParts: result.streamParts.length })}`,
    );

    const firstPartAt = this.streamBoundary(result.streamParts, 'first');
    const completedAt = this.streamBoundary(result.streamParts, 'last') ?? new Date();
    const message = await this.messageRepo.save({
      role: MessageRole.ASSISTANT,
      content: normalizedText,
      output: normalizedText,
      streamParts: result.streamParts,
      usage: result.usage,
      finishReason: result.finishReason,
      providerMetadata: result.providerMetadata,
      taskId,
      task: { id: taskId },
      stepId,
      ...(stepId ? { step: { id: stepId } } : {}),
      generationStartedAt: firstPartAt,
      firstPartAt,
      completedAt,
      lifecycleStatus: 'completed',
    });
    message.persistedAt = new Date();
    await this.messageRepo.update(message.id, { persistedAt: message.persistedAt });

    this.logger.info(`Message created: ${message.id}`);

    return message;
  }

  async updateMessage(id: UUID, data: DeepPartial<MessageEntity>): Promise<MessageEntity> {
    this.logger.info(`Updating message: ${id}`);

    await this.findById(id);
    await this.messageRepo.update(id, data as QueryDeepPartialEntity<MessageEntity>);

    this.logger.info(`Message updated: ${id}`);

    return await this.findById(id);
  }

  async deleteConversationMessagesFrom(message: MessageEntity): Promise<number> {
    if (!message.conversationId) {
      throw new NotFoundException(`Message has no conversation: ${message.id}`);
    }

    this.logger.info(
      `Deleting conversation messages from revision point: ${JSON.stringify({ messageId: message.id, conversationId: message.conversationId })}`,
    );
    const result = await this.messageRepo.update(
      { conversationId: message.conversationId, createdAt: MoreThanOrEqual(message.createdAt) },
      {
        contextExcluded: true,
        contextExclusionReason: 'superseded_by_revision',
        contextExcludedAt: new Date(),
        supersededAt: new Date(),
        supersessionReason: `revision_from:${message.id}`,
      },
    );
    const superseded = result.affected ?? 0;
    this.logger.info(`Superseded conversation messages after revision: ${JSON.stringify({ conversationId: message.conversationId, superseded })}`);
    return superseded;
  }

  async markMessagesExcludedFromContext(ids: UUID[], reason: string): Promise<void> {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return;

    this.logger.info(`Marking messages excluded from context: ${JSON.stringify({ count: uniqueIds.length, reason })}`);
    await this.messageRepo.update({ id: In(uniqueIds) }, {
      contextExcluded: true,
      contextExclusionReason: reason,
      contextExcludedAt: new Date(),
    } as QueryDeepPartialEntity<MessageEntity>);
    this.logger.info(`Marked messages excluded from context: ${uniqueIds.length}`);
  }

  private stringifyPrompt(prompt: ParsedUserPrompt[]): string {
    return prompt
      .map((part) => {
        if (part.type === 'text') return part.text;
        if (part.type === 'review-comment')
          return `${part.comment} ${part.repositoryRelativePath ? `${part.repositoryRelativePath}/` : ''}${part.filePath}:${part.line}`;
        return part.textPreview || part.url || part.name || '';
      })
      .join(' ')
      .trim();
  }

  private normalizeAssistantText(text: string): string {
    return text.trim().length > 0 ? text : '';
  }

  private streamBoundary(parts: AssistantGenerationResult['streamParts'], position: 'first' | 'last'): Date | null {
    const candidates = position === 'first' ? parts : [...parts].reverse();
    for (const part of candidates) {
      if (typeof part.occurredAt !== 'string') continue;
      const date = new Date(part.occurredAt);
      if (!Number.isNaN(date.getTime())) return date;
    }
    return null;
  }
}
