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

  async *subscribe(filter: { agencyId: string; taskIds?: string[] }): AsyncIterable<TaskEntity> {
    this.logger.info(`subscribing to task stream filter=${JSON.stringify(filter)}`);
    const iterator = on(this.emitter, 'task.stream') as AsyncIterableIterator<[TaskEntity]>;
    const taskIds = filter.taskIds ? new Set(filter.taskIds) : null;

    try {
      for await (const [task] of iterator) {
        if (task.agencyId !== filter.agencyId) continue;
        if (taskIds && !taskIds.has(task.id)) continue;
        yield task as TaskEntity;
      }
    } finally {
      // Ensure the Node EventEmitter listener is detached if the consumer
      // abandons the generator (return/throw). Without this, every aborted
      // subscribe leaks a listener and eventually hits maxListeners.
      await iterator.return?.(undefined);
    }
  }

  async *subscribeToProgress(
    taskId: string,
    signal?: AbortSignal
  ): AsyncIterable<TaskProgressChunk> {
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
