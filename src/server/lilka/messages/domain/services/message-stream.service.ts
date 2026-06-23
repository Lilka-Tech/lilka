import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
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
export class MessageStreamService implements OnModuleDestroy {
  private static readonly MAX_BUFFER_SIZE = 2_000;
  private static readonly BUFFER_TTL_MS = 5 * 60 * 1000;
  private static readonly CLEANUP_INTERVAL_MS = 60 * 1000;

  private readonly emitter = new EventEmitter();
  private readonly sequences = new Map<string, number>();
  private readonly buffers = new Map<string, TaskMessageStreamEvent[]>();
  private readonly lastActivity = new Map<string, number>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectPinoLogger(MessageStreamService.name)
    private readonly logger: PinoLogger,
  ) {
    this.emitter.setMaxListeners(100);
    this.cleanupTimer = setInterval(() => this.evictStaleBuffers(), MessageStreamService.CLEANUP_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }

  releaseTask(taskId: string): void {
    this.buffers.delete(taskId);
    this.sequences.delete(taskId);
    this.lastActivity.delete(taskId);
    this.emitter.removeAllListeners(this.eventName(taskId));
  }

  publishTaskChunk(taskId: string, stepId: string, chunk: MessageStreamChunk): void {
    const event = this.withEnvelope(taskId, stepId, chunk);
    this.appendBuffer(taskId, event);
    this.lastActivity.set(taskId, Date.now());
    this.emitter.emit(this.eventName(taskId), event);
  }

  async *subscribeTask(taskId: string, signal?: AbortSignal, options?: { fromSequence?: number }): AsyncIterable<TaskMessageStreamEvent> {
    const fromSequence = Math.max(0, options?.fromSequence ?? 0);
    this.logger.info(`taskId="${taskId}", fromSequence=${fromSequence}`);
    let lastSequence = fromSequence;

    for (const event of this.bufferedEventsAfter(taskId, fromSequence)) {
      yield event;
      lastSequence = Math.max(lastSequence, event.sequence);
    }

    const iterator = on(this.emitter, this.eventName(taskId)) as AsyncIterableIterator<[TaskMessageStreamEvent]>;
    const abortCleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      for await (const [event] of iterator) {
        if (event.sequence <= lastSequence) continue;
        yield event;
        lastSequence = event.sequence;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }

  private bufferedEventsAfter(taskId: string, fromSequence: number): TaskMessageStreamEvent[] {
    return (this.buffers.get(taskId) ?? []).filter((event) => event.sequence > fromSequence);
  }

  private appendBuffer(taskId: string, event: TaskMessageStreamEvent): void {
    const buffer = this.buffers.get(taskId) ?? [];
    buffer.push(event);
    if (buffer.length > MessageStreamService.MAX_BUFFER_SIZE) {
      buffer.splice(0, buffer.length - MessageStreamService.MAX_BUFFER_SIZE);
    }
    this.buffers.set(taskId, buffer);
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

  private evictStaleBuffers(): void {
    const now = Date.now();
    for (const [taskId, lastTime] of this.lastActivity) {
      if (now - lastTime > MessageStreamService.BUFFER_TTL_MS) {
        this.releaseTask(taskId);
      }
    }
  }
}
