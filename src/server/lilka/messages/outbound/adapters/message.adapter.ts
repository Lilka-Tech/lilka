import { Injectable, Logger } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { MessageServiceContract } from '../../domain/contracts/message-service.contract';
import { MessageService } from '../../domain/services/message.service';
import type {
  AppStreamToolApprovalRequest,
  SubagentStreamEvent,
} from '../../domain/types/stream-events';
import type { StreamInput } from '../../domain/types/stream-input.type';

@Injectable()
export class MessageAdapter extends MessageServiceContract {
  private readonly logger = new Logger(MessageAdapter.name);

  constructor(private readonly messageService: MessageService) {
    super();
  }

  async *generateStream(
    input: StreamInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest,
    string,
    unknown
  > {
    this.logger.log(`Generating stream for task ${input.taskId} via adapter`);
    return yield* this.messageService.generateStream(input);
  }
}
