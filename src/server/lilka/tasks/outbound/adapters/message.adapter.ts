import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { StreamInput } from '@/server/lilka/messages/domain/dtos/messages.dto';
import { GenerateStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-stream.use-case';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';
import { MessageContract } from '../../domain/contracts/message.contract';

@Injectable()
export class MessageAdapter implements MessageContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly generateStreamUseCase: GenerateStreamUseCase,
  ) {}

  async *generateStream(input: StreamInput): AsyncGenerator<DomainStreamChunk, string, unknown> {
    this.logger.info(`taskId=${input.taskId} agentId=${input.agentId}`);
    try {
      const result = yield* this.generateStreamUseCase.execute(input);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
