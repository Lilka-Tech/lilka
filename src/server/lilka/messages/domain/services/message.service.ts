import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { MessageEntity } from '../entities/message.entity';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '../types/stream-events';
import type { StreamInput } from '../types/stream-input.type';
import { GenerateStreamUseCase } from '../use-cases/generate-stream.use-case';
import { GetMessagesByTaskUseCase } from '../use-cases/get-messages-by-task.use-case';
import { UpdateMessageUseCase } from '../use-cases/update-message.use-case';

/**
 * Facade over message use-cases. Preserves legacy contract for existing
 * consumers (MessageAdapter, MessageRouter, TasksModule). New code should
 * consume the use-cases directly.
 */
@Injectable()
export class MessageService {
  constructor(
    private readonly generateStreamUseCase: GenerateStreamUseCase,
    private readonly updateMessageUseCase: UpdateMessageUseCase,
    private readonly getMessagesByTaskUseCase: GetMessagesByTaskUseCase,
  ) {}

  public generateStream(
    input: StreamInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest,
    string,
    unknown
  > {
    return this.generateStreamUseCase.execute(input);
  }

  updateMessage(input: { messageId: string; content: string }): Promise<MessageEntity | null> {
    return this.updateMessageUseCase.execute(input);
  }

  getMessagesByTask(taskId: string): Promise<MessageEntity[]> {
    return this.getMessagesByTaskUseCase.execute(taskId);
  }
}
