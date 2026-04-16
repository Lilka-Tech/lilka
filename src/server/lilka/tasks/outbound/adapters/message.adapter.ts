import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { MessageService } from '@/server/lilka/messages/domain/services/message.service';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '@/server/lilka/messages/domain/types/stream-events';
import type { StreamInput } from '@/server/lilka/messages/domain/types/stream-input.type';
import { MessageContract } from '../../domain/contracts/message.contract';

@Injectable()
export class MessageAdapter extends MessageContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly messageService: MessageService,
  ) {
    super();
  }

  async *generateStream(input: StreamInput): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest, string, unknown> {
    this.logger.info(`taskId=${input.taskId} agentId=${input.agentId}`);
    try {
      const result = yield* this.messageService.generateStream(input);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
