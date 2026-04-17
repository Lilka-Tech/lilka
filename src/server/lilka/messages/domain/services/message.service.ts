import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';
import { MessageEntity } from '../entities/message.entity';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '../types/stream-events';
import type { StreamInput } from '../types/stream-input.type';
import { GenerateStreamUseCase } from '../use-cases/generate-stream.use-case';
import { GetMessagesByTaskUseCase } from '../use-cases/get-messages-by-task.use-case';
import { UpdateMessageUseCase } from '../use-cases/update-message.use-case';

@Injectable()
export class MessageService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly generateStreamUseCase: GenerateStreamUseCase,
    private readonly updateMessageUseCase: UpdateMessageUseCase,
    private readonly getMessagesByTaskUseCase: GetMessagesByTaskUseCase,
  ) {}

  public generateStream(input: StreamInput): AsyncGenerator<DomainStreamChunk | SubagentStreamEvent | AppStreamToolApprovalRequest, string, unknown> {
    this.logger.info(`input=taskId="${input.taskId}", agentId="${input.agentId}"`);
    const result = this.generateStreamUseCase.execute(input);
    this.logger.info(`completed`);
    return result;
  }

  updateMessage(input: { messageId: string; content: string }): Promise<MessageEntity | null> {
    this.logger.info(`input=messageId="${input.messageId}"`);
    const result = this.updateMessageUseCase.execute(input);
    this.logger.info(`completed`);
    return result;
  }

  getMessagesByTask(taskId: string): Promise<MessageEntity[]> {
    this.logger.info(`input=taskId="${taskId}"`);
    const result = this.getMessagesByTaskUseCase.execute(taskId);
    this.logger.info(`completed`);
    return result;
  }
}
