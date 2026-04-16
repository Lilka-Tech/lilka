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
    const iterator = on(this.emitter, 'task.stream');

    for await (const [task] of iterator) {
      yield task as TaskEntity;
    }
  }

  async *subscribeToProgress(taskId: string): AsyncIterable<TaskProgressChunk> {
    this.logger.info(`taskId="${taskId}"`);
    const eventName = `task.progress.${taskId}`;
    const iterator = on(this.emitter, eventName);

    for await (const [chunk] of iterator) {
      yield chunk as TaskProgressChunk;
    }
  }
}
