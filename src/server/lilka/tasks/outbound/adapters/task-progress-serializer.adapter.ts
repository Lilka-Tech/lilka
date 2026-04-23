import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { TaskProgressSerializerContract } from '../../domain/contracts/task-progress-serializer.contract';
import type { TaskProgressChunk } from '../../domain/types/task-progress-chunk.type';
import { TaskProgressChunkMapper } from '../mappers/task-progress-chunk.mapper';

@Injectable()
export class TaskProgressSerializerAdapter implements TaskProgressSerializerContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly taskProgressChunkMapper: TaskProgressChunkMapper,
  ) {}

  serialize(taskId: string, chunk: DomainStreamChunk): TaskProgressChunk | null {
    this.logger.debug(`input=taskId="${taskId}"`);
    const result = this.taskProgressChunkMapper.mapChunk(taskId, chunk);
    this.logger.debug(`completed result=${result ? result.type : 'null'}`);
    return result;
  }
}
