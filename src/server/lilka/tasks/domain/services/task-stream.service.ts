import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { TaskEntity } from '../entities/task.entity';
import type { TaskProgressChunk } from '../types/task-progress-chunk.type';

export type { TaskProgressChunk };

@Injectable()
export class TaskStreamService {
  private readonly emitter = new EventEmitter();

  publish(task: TaskEntity) {
    this.emitter.emit('task.stream', task);
  }

  publishChunk(chunk: TaskProgressChunk) {
    this.emitter.emit(`task.progress.${chunk.taskId}`, chunk);
  }

  async *subscribe(): AsyncIterable<TaskEntity> {
    const iterator = on(this.emitter, 'task.stream');

    for await (const [task] of iterator) {
      yield task as TaskEntity;
    }
  }

  async *subscribeToProgress(taskId: string): AsyncIterable<TaskProgressChunk> {
    const eventName = `task.progress.${taskId}`;
    const iterator = on(this.emitter, eventName);

    for await (const [chunk] of iterator) {
      yield chunk as TaskProgressChunk;
    }
  }
}
