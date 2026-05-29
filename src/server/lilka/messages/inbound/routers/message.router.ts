import { BadRequestException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Router, Subscription } from 'nestjs-trpc';
import { MessageStreamService } from '../../domain/services/message-stream.service';
import { GenerateConversationStreamUseCase } from '../../domain/use-cases/generate-conversation-stream.use-case';
import { UpdateMessageUseCase } from '../../domain/use-cases/update-message.use-case';
import {
  type ConversationStreamAttachmentInput,
  type ConversationStreamInput,
  SubscriptionConversationStreamInput,
  type SubscriptionTaskMessageStream,
  SubscriptionTaskMessageStreamInput,
  TaskMessageStreamEventSchema,
  type UpdateMessageInput,
  UpdateMessageInputSchema,
} from '../dtos/message.dto';

@Router()
export class MessageRouter {
  constructor(
    @InjectPinoLogger(MessageRouter.name)
    private readonly logger: PinoLogger,
    private readonly generateConversationStreamUseCase: GenerateConversationStreamUseCase,
    private readonly updateMessageUseCase: UpdateMessageUseCase,
    private readonly messageStream: MessageStreamService,
  ) {}

  @Subscription({
    input: SubscriptionConversationStreamInput,
  })
  async *generateConversationStream(@Input() data: ConversationStreamInput, @Options() options: ProcedureOptions) {
    this.logger.info(`input=${JSON.stringify({ ...data, userPrompt: `[${data.userPrompt.length} chars]` })}`);
    if (!data.agentId) {
      throw new BadRequestException('agentId is required to stream an assistant reply');
    }
    const attachments = (data.attachments ?? []).filter((attachment) => Boolean(attachment.path)).map((attachment) => ({ path: attachment.path as string }));
    const uploadedAttachmentParts = (data.attachments ?? [])
      .filter((attachment) => !attachment.path)
      .map((attachment) => this.toUploadedAttachmentPart(attachment));
    try {
      yield* this.generateConversationStreamUseCase.execute({
        ...data,
        agentId: data.agentId,
        attachments,
        uploadedAttachmentParts,
        abortSignal: options.signal,
      });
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
    this.logger.info(`input=${JSON.stringify({ id: data.id, fields: Object.keys(data).filter((key) => key !== 'id') })}`);
    return this.updateMessageUseCase.execute(data);
  }

  @Subscription({
    input: SubscriptionTaskMessageStreamInput,
    output: TaskMessageStreamEventSchema,
  })
  subscribeTaskMessageStream(@Input() data: SubscriptionTaskMessageStream) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    return this.messageStream.subscribeTask(data.taskId);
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
