import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

export type TaskMessageStreamEvent = MessageStreamChunk & {
  id: string;
  sequence: number;
  taskId: string;
  stepId: string;
  createdAt: string;
};

@Injectable()
export class MessageStreamService {
  private readonly emitter = new EventEmitter();
  private readonly sequences = new Map<string, number>();

  constructor(
    @InjectPinoLogger(MessageStreamService.name)
    private readonly logger: PinoLogger,
  ) {
    this.emitter.setMaxListeners(100);
  }

  publishTaskChunk(taskId: string, stepId: string, chunk: MessageStreamChunk): void {
    const event = this.withEnvelope(taskId, stepId, chunk);
    this.logger.info(`taskId="${taskId}", stepId="${stepId}", type="${event.type}"`);
    this.emitter.emit(this.eventName(taskId), event);
  }

  async *subscribeTask(taskId: string, signal?: AbortSignal): AsyncIterable<TaskMessageStreamEvent> {
    this.logger.info(`taskId="${taskId}"`);
    const iterator = on(this.emitter, this.eventName(taskId)) as AsyncIterableIterator<[TaskMessageStreamEvent]>;
    const abortCleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      for await (const [event] of iterator) {
        yield event;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }

  private withEnvelope(taskId: string, stepId: string, chunk: MessageStreamChunk): TaskMessageStreamEvent {
    return {
      ...chunk,
      id: randomUUID(),
      sequence: this.nextSequence(taskId),
      taskId,
      stepId,
      createdAt: new Date().toISOString(),
    };
  }

  private nextSequence(taskId: string): number {
    const next = (this.sequences.get(taskId) ?? 0) + 1;
    this.sequences.set(taskId, next);
    return next;
  }

  private eventName(taskId: string): string {
    return `message.task.${taskId}`;
  }
}
