import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Router, Subscription } from 'nestjs-trpc';
import { MutationRespondToToolApprovalInput, type RespondToToolApprovalInput } from '../../domain/dtos/messages.dto';
import { type StreamInput, SubscriptionStreamInput } from '../../domain/dtos/stream.dto';
import { MessageService } from '../../domain/services/message.service';
import { ToolApprovalService } from '../../domain/services/tool-approval.service';

@Router({ alias: 'messageRouter' })
export class MessageRouter {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(MessageService) private readonly messageService: MessageService,
    @Inject(ToolApprovalService) private readonly toolApprovalService: ToolApprovalService,
  ) {}

  @Subscription({
    input: SubscriptionStreamInput,
  })
  async *stream(@Input() data: StreamInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      yield* this.messageService.generateStream(data);
      this.logger.info(`completed`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationRespondToToolApprovalInput,
  })
  async respondToToolApproval(@Input() data: RespondToToolApprovalInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      this.toolApprovalService.respondToApproval(data.requestId, data.approved, data.taskId);
      const result = { success: true };
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
