import { Inject } from '@nestjs/common';
import { Input, Mutation, Router, Subscription } from 'nestjs-trpc';
import {
  MutationRespondToToolApprovalInput,
  type RespondToToolApprovalInput,
} from '../../domain/dtos/messages.dto';
import { type StreamInput, SubscriptionStreamInput } from '../../domain/dtos/stream.dto';
import { MessageService } from '../../domain/services/message.service';
import { ToolApprovalService } from '../../domain/services/tool-approval.service';

@Router({ alias: 'messageRouter' })
export class MessageRouter {
  constructor(
    @Inject(MessageService) private readonly messageService: MessageService,
    @Inject(ToolApprovalService) private readonly toolApprovalService: ToolApprovalService,
  ) {}

  @Subscription({
    input: SubscriptionStreamInput,
  })
  async *stream(@Input() data: StreamInput) {
    yield* this.messageService.generateStream(data);
  }

  @Mutation({
    input: MutationRespondToToolApprovalInput,
  })
  respondToToolApproval(@Input() data: RespondToToolApprovalInput) {
    this.toolApprovalService.respondToApproval(data.requestId, data.approved, data.taskId);
    return { success: true };
  }
}
