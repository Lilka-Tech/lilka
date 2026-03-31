import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { TaskEntity } from '../entities/task.entity';

export interface TaskProgressChunk {
  taskId: string;
  stepId?: string;
  stepName?: string;
  type: 'text-delta' | 'reasoning' | 'tool-call' | 'tool-result' | 'step-start' | 'step-done' | 'quality-gate-result' | 'error' | 'usage';
  text?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  totalCost?: number;
  toolName?: string;
  args?: unknown;
  result?: unknown;
  passed?: boolean;
  feedback?: string;
  attempt?: number;
  maxRetries?: number;
  returnToStepId?: string;
}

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
