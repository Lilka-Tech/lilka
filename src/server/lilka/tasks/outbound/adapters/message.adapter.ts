import { Inject, Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { MessageServiceContract } from '@/server/lilka/messages/domain/contracts/message-service.contract';
import type {
  AppStreamToolApprovalRequest,
  SubagentStreamEvent,
} from '@/server/lilka/messages/domain/types/stream-events';
import type { StreamInput } from '@/server/lilka/messages/domain/types/stream-input.type';
import { MessageContract } from '../../domain/contracts/message.contract';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class MessageAdapter extends MessageContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(MessageServiceContract)
    private readonly messageService: MessageServiceContract,
  ) {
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
    this.logger.info(`Generating stream for task ${input.taskId} via tasks message adapter`);
    return yield* this.messageService.generateStream(input);
  }
}
