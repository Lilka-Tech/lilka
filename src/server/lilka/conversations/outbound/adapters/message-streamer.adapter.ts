import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { GenerateStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-stream.use-case';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { MessageStreamerContract } from '../../domain/contracts/message-streamer.contract';
import type { MessageStreamEvent, MessageStreamInput } from '../../domain/dtos/conversation.dto';

@Injectable()
export class MessageStreamerAdapter implements MessageStreamerContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly generateStreamUseCase: GenerateStreamUseCase,
  ) {}

  async *generateStream(input: MessageStreamInput): AsyncGenerator<DomainStreamChunk | MessageStreamEvent, string, unknown> {
    this.logger.info(`taskId=${input.taskId} agentId=${input.agentId}`);
    const result = yield* this.generateStreamUseCase.execute(input);
    this.logger.info('completed');
    return result;
  }
}
