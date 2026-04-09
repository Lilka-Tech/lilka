import { Input, Mutation, Router, Subscription } from 'nestjs-trpc';
import { MessageService } from '../../domain/services/message.service';
import { ToolApprovalService } from '../../domain/services/tool-approval.service';
import { type StreamInput, SubscriptionStreamInput } from '../dtos/stream.dtos';
import {
  MutationRespondToToolApprovalInput,
  type RespondToToolApprovalInput,
} from '../dtos/messages.dtos';

@Router()
export class MessageRouter {
  constructor(
    private readonly messageService: MessageService,
    private readonly toolApprovalService: ToolApprovalService,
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
