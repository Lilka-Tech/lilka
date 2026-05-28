import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TaskProgressChunk } from '../dtos/task.dto';
import { TaskEntity } from '../entities/task.entity';

export type { TaskProgressChunk };

@Injectable()
export class TaskStreamService {
  private readonly emitter = new EventEmitter();

  constructor(private readonly logger: PinoLogger) {
    this.emitter.setMaxListeners(100);
  }

  publish(task: TaskEntity) {
    this.logger.info(`taskId="${task.id}", status="${task.status}"`);
    this.emitter.emit('task.stream', task);
  }

  publishChunk(chunk: TaskProgressChunk) {
    this.logger.info(`taskId="${chunk.taskId}", type="${chunk.type}"`);
    this.emitter.emit(`task.progress.${chunk.taskId}`, chunk);
  }

  async *subscribeToProgress(taskId: string, signal?: AbortSignal): AsyncIterable<TaskProgressChunk> {
    this.logger.info(`taskId="${taskId}"`);
    const eventName = `task.progress.${taskId}`;
    const iterator = on(this.emitter, eventName) as AsyncIterableIterator<[TaskProgressChunk]>;

    const abortCleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      for await (const [chunk] of iterator) {
        yield chunk as TaskProgressChunk;
        if (chunk.type === 'done' || chunk.type === 'error') break;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }
}
