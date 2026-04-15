import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { MessageServiceContract } from '../../domain/contracts/message-service.contract';
import { MessageService } from '../../domain/services/message.service';
import type {
  AppStreamToolApprovalRequest,
  SubagentStreamEvent,
} from '../../domain/types/stream-events';
import type { StreamInput } from '../../domain/types/stream-input.type';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class MessageAdapter extends MessageServiceContract {
  constructor(private readonly logger: PinoLogger, private readonly messageService: MessageService) {
    super();
    this.logger.setContext(MessageAdapter.name);
  }

  async *generateStream(
    input: StreamInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest,
    string,
    unknown
  > {
    this.logger.info(`Generating stream for task ${input.taskId} via adapter`);
    return yield* this.messageService.generateStream(input);
  }
}
