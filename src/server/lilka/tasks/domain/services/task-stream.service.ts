import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskEntity } from '../entities/task.entity';
import type { TaskProgressChunk } from '../types/task-progress-chunk.type';

export type { TaskProgressChunk };

@Injectable()
export class TaskStreamService {
  private readonly emitter = new EventEmitter();

  constructor(private readonly logger: PinoLogger) {}

  publish(task: TaskEntity) {
    this.logger.info(`taskId="${task.id}", status="${task.status}"`);
    this.emitter.emit('task.stream', task);
  }

  publishChunk(chunk: TaskProgressChunk) {
    this.logger.info(`taskId="${chunk.taskId}", type="${chunk.type}"`);
    this.emitter.emit(`task.progress.${chunk.taskId}`, chunk);
  }

  async *subscribe(): AsyncIterable<TaskEntity> {
    this.logger.info(`subscribing to task stream`);
    const iterator = on(this.emitter, 'task.stream') as AsyncIterableIterator<[TaskEntity]>;

    try {
      for await (const [task] of iterator) {
        yield task as TaskEntity;
      }
    } finally {
      // Ensure the Node EventEmitter listener is detached if the consumer
      // abandons the generator (return/throw). Without this, every aborted
      // subscribe leaks a listener and eventually hits maxListeners.
      await iterator.return?.(undefined);
    }
  }

  async *subscribeToProgress(taskId: string): AsyncIterable<TaskProgressChunk> {
    this.logger.info(`taskId="${taskId}"`);
    const eventName = `task.progress.${taskId}`;
    const iterator = on(this.emitter, eventName) as AsyncIterableIterator<[TaskProgressChunk]>;

    try {
      for await (const [chunk] of iterator) {
        yield chunk as TaskProgressChunk;
      }
    } finally {
      await iterator.return?.(undefined);
    }
  }
}
