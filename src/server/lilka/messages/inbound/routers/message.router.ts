import { BadRequestException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Router, Subscription } from 'nestjs-trpc';
import { GenerateConversationStreamUseCase } from '../../domain/use-cases/generate-conversation-stream.use-case';
import { SubscribeTaskMessagesUseCase } from '../../domain/use-cases/subscribe-task-messages.use-case';
import { UpdateMessageUseCase } from '../../domain/use-cases/update-message.use-case';
import {
  type ConversationStreamAttachmentInput,
  type ConversationStreamInput,
  SubscriptionConversationStreamInput,
  type SubscribeTaskMessagesInput,
  SubscriptionTaskMessagesInput,
  type UpdateMessageInput,
  UpdateMessageInputSchema,
} from '../dtos/message.dto';

@Router()
export class MessageRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly subscribeTaskMessagesUseCase: SubscribeTaskMessagesUseCase,
    private readonly generateConversationStreamUseCase: GenerateConversationStreamUseCase,
    private readonly updateMessageUseCase: UpdateMessageUseCase,
  ) {}

  @Subscription({
    input: SubscriptionTaskMessagesInput,
  })
  async *subscribeToTaskMessages(@Input() data: SubscribeTaskMessagesInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      yield* this.subscribeTaskMessagesUseCase.execute(data.taskId);
      this.logger.info(`completed`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Subscription({
    input: SubscriptionConversationStreamInput,
  })
  async *generateConversationStream(@Input() data: ConversationStreamInput) {
    this.logger.info(`input=${JSON.stringify({ ...data, userPrompt: `[${data.userPrompt.length} chars]` })}`);
    if (!data.agentId) {
      throw new BadRequestException('agentId is required to stream an assistant reply');
    }
    const attachments = (data.attachments ?? []).filter((attachment) => Boolean(attachment.path)).map((attachment) => ({ path: attachment.path as string }));
    const uploadedAttachmentParts = (data.attachments ?? [])
      .filter((attachment) => !attachment.path)
      .map((attachment) => this.toUploadedAttachmentPart(attachment));
    try {
      yield* this.generateConversationStreamUseCase.execute({ ...data, agentId: data.agentId, attachments, uploadedAttachmentParts });
      this.logger.info(`completed`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: UpdateMessageInputSchema,
  })
  async updateMessage(@Input() data: UpdateMessageInput) {
    this.logger.info(`input=${JSON.stringify({ messageId: data.messageId, contentLength: data.content.length })}`);
    return this.updateMessageUseCase.execute(data);
  }

  private toUploadedAttachmentPart(attachment: ConversationStreamAttachmentInput) {
    if (!attachment.id) {
      throw new BadRequestException('Conversation stream attachments require id or path');
    }
    return {
      type: 'file' as const,
      mediaType: attachment.mimeType ?? 'application/octet-stream',
      url: `attachment://${attachment.id}`,
      delivery: 'text' as const,
      textPreview: attachment.name ? `Uploaded attachment: ${attachment.name}` : `Uploaded attachment: ${attachment.id}`,
      name: attachment.name,
      size: attachment.size,
    };
  }
}
