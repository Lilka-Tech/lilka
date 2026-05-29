import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskExecutionEvent } from '../dtos/task-execution.dto';
import { TaskEntity } from '../entities/task.entity';

@Injectable()
export class TaskLiveEventService {
  private readonly emitter = new EventEmitter();
  private readonly sequences = new Map<string, number>();

  constructor(
    @InjectPinoLogger(TaskLiveEventService.name)
    private readonly logger: PinoLogger,
  ) {
    this.emitter.setMaxListeners(100);
  }

  publishTask(task: TaskEntity): void {
    this.publish(task.id, {
      source: 'task',
      kind: 'task.updated',
      type: 'task-updated',
      taskId: task.id,
      status: task.status,
      task,
    });
  }

  publish(
    taskId: string,
    event: Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> & Partial<Pick<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'>>,
  ): void {
    const next = this.withEnvelope(taskId, event);
    this.logger.info(`taskId="${taskId}", kind="${next.kind}", type="${next.type}"`);
    this.emitter.emit(this.eventName(taskId), next);
  }

  async *subscribe(taskId: string, signal?: AbortSignal): AsyncIterable<TaskExecutionEvent> {
    this.logger.info(`taskId="${taskId}"`);
    const iterator = on(this.emitter, this.eventName(taskId)) as AsyncIterableIterator<[TaskExecutionEvent]>;
    const abortCleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      for await (const [event] of iterator) {
        yield event;
        if (this.isTerminal(event)) break;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }

  private withEnvelope(
    taskId: string,
    event: Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> & Partial<Pick<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'>>,
  ): TaskExecutionEvent {
    return {
      ...event,
      id: event.id ?? randomUUID(),
      sequence: event.sequence ?? this.nextSequence(taskId),
      taskId,
      createdAt: event.createdAt ?? new Date().toISOString(),
    };
  }

  private nextSequence(taskId: string): number {
    const next = (this.sequences.get(taskId) ?? 0) + 1;
    this.sequences.set(taskId, next);
    return next;
  }

  private isTerminal(event: TaskExecutionEvent): boolean {
    return event.kind === 'task.completed' || event.kind === 'task.failed' || event.kind === 'task.cancelled';
  }

  private eventName(taskId: string): string {
    return `task.execution.${taskId}`;
  }
}
