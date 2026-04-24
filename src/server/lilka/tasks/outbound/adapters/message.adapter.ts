import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { GenerateStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-stream.use-case';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { MessageContract } from '../../domain/contracts/message.contract';
import type { MessageStreamInput } from '../../domain/dtos/task.dto';

@Injectable()
export class MessageAdapter implements MessageContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly moduleRef: ModuleRef,
  ) {}

  async *generateStream(input: MessageStreamInput): AsyncGenerator<DomainStreamChunk, string, unknown> {
    this.logger.info(`taskId=${input.taskId} agentId=${input.agentId}`);
    try {
      const generateStreamUseCase = this.moduleRef.get(GenerateStreamUseCase, { strict: false });
      const result = yield* generateStreamUseCase.execute(input);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
