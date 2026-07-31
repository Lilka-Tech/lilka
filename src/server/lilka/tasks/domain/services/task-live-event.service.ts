import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskExecutionEvent } from '../dtos/task-execution.dto';
import { TaskEntity } from '../entities/task.entity';

@Injectable()
export class TaskLiveEventService implements OnModuleDestroy {
  private static readonly MAX_BUFFER_SIZE = 500;
  private static readonly BUFFER_TTL_MS = 5 * 60 * 1000;
  private static readonly CLEANUP_INTERVAL_MS = 60 * 1000;

  private readonly emitter = new EventEmitter();
  private readonly sequences = new Map<string, number>();
  private readonly buffers = new Map<string, TaskExecutionEvent[]>();
  private readonly lastActivity = new Map<string, number>();
  private readonly taskAgencies = new Map<string, string>();
  private readonly agencySequences = new Map<string, number>();
  private readonly agencyBuffers = new Map<string, TaskExecutionEvent[]>();
  private readonly agencyLastActivity = new Map<string, number>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectPinoLogger(TaskLiveEventService.name)
    private readonly logger: PinoLogger,
  ) {
    this.emitter.setMaxListeners(100);
    this.cleanupTimer = setInterval(() => this.evictStaleBuffers(), TaskLiveEventService.CLEANUP_INTERVAL_MS);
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

  registerTaskAgency(taskId: string, agencyId: string | null | undefined): void {
    if (agencyId) this.taskAgencies.set(taskId, agencyId);
  }

  publishTask(task: TaskEntity): void {
    this.registerTaskAgency(task.id, task.agencyId);
    this.lastActivity.set(task.id, Date.now());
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
    this.appendBuffer(taskId, next);
    this.emitter.emit(this.eventName(taskId), next);
    const agencyId = this.taskAgencies.get(taskId);
    if (agencyId) this.publishAgency(agencyId, next);
  }

  async *subscribe(taskId: string, signal?: AbortSignal, options?: { fromSequence?: number }): AsyncIterable<TaskExecutionEvent> {
    const fromSequence = Math.max(0, options?.fromSequence ?? 0);
    this.logger.info(`taskId="${taskId}", fromSequence=${fromSequence}`);
    let lastSequence = fromSequence;

    for (const event of this.bufferedEventsAfter(taskId, fromSequence)) {
      yield event;
      lastSequence = Math.max(lastSequence, event.sequence);
      if (this.isTerminal(event)) return;
    }

    const iterator = on(this.emitter, this.eventName(taskId)) as AsyncIterableIterator<[TaskExecutionEvent]>;
    const abortCleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      for await (const [event] of iterator) {
        if (event.sequence <= lastSequence) continue;
        yield event;
        lastSequence = event.sequence;
        if (this.isTerminal(event)) break;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }

  async *subscribeAgency(agencyId: string, signal?: AbortSignal, options?: { fromSequence?: number }): AsyncIterable<TaskExecutionEvent> {
    const fromSequence = Math.max(0, options?.fromSequence ?? 0);
    this.logger.info(`agencyId="${agencyId}", fromSequence=${fromSequence}`);
    let lastSequence = fromSequence;

    for (const event of this.agencyBufferedEventsAfter(agencyId, fromSequence)) {
      yield event;
      lastSequence = Math.max(lastSequence, event.sequence);
    }

    const iterator = on(this.emitter, this.agencyEventName(agencyId)) as AsyncIterableIterator<[TaskExecutionEvent]>;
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

  private bufferedEventsAfter(taskId: string, fromSequence: number): TaskExecutionEvent[] {
    return (this.buffers.get(taskId) ?? []).filter((event) => event.sequence > fromSequence);
  }

  private agencyBufferedEventsAfter(agencyId: string, fromSequence: number): TaskExecutionEvent[] {
    return (this.agencyBuffers.get(agencyId) ?? []).filter((event) => event.sequence > fromSequence);
  }

  private appendBuffer(taskId: string, event: TaskExecutionEvent): void {
    const buffer = this.buffers.get(taskId) ?? [];
    buffer.push(event);
    if (buffer.length > TaskLiveEventService.MAX_BUFFER_SIZE) {
      buffer.splice(0, buffer.length - TaskLiveEventService.MAX_BUFFER_SIZE);
    }
    this.buffers.set(taskId, buffer);
  }

  private publishAgency(agencyId: string, event: TaskExecutionEvent): void {
    const agencyEvent = { ...event, id: randomUUID(), sequence: this.nextAgencySequence(agencyId) };
    const buffer = this.agencyBuffers.get(agencyId) ?? [];
    buffer.push(agencyEvent);
    if (buffer.length > TaskLiveEventService.MAX_BUFFER_SIZE) {
      buffer.splice(0, buffer.length - TaskLiveEventService.MAX_BUFFER_SIZE);
    }
    this.agencyBuffers.set(agencyId, buffer);
    this.agencyLastActivity.set(agencyId, Date.now());
    this.emitter.emit(this.agencyEventName(agencyId), agencyEvent);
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
      createdAt: this.normalizeEventCreatedAt(event.createdAt),
    };
  }

  private normalizeEventCreatedAt(value: unknown): string {
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    return new Date().toISOString();
  }

  private nextSequence(taskId: string): number {
    const next = (this.sequences.get(taskId) ?? 0) + 1;
    this.sequences.set(taskId, next);
    return next;
  }

  private nextAgencySequence(agencyId: string): number {
    const next = (this.agencySequences.get(agencyId) ?? 0) + 1;
    this.agencySequences.set(agencyId, next);
    return next;
  }

  private isTerminal(event: TaskExecutionEvent): boolean {
    return event.kind === 'task.completed' || event.kind === 'task.failed' || event.kind === 'task.cancelled';
  }

  private eventName(taskId: string): string {
    return `task.execution.${taskId}`;
  }

  private agencyEventName(agencyId: string): string {
    return `agency.execution.${agencyId}`;
  }

  private evictStaleBuffers(): void {
    const now = Date.now();
    for (const [taskId, lastTime] of this.lastActivity) {
      if (now - lastTime > TaskLiveEventService.BUFFER_TTL_MS) {
        this.releaseTask(taskId);
      }
    }
    for (const [agencyId, lastTime] of this.agencyLastActivity) {
      if (now - lastTime > TaskLiveEventService.BUFFER_TTL_MS) {
        this.agencyBuffers.delete(agencyId);
        this.agencySequences.delete(agencyId);
        this.agencyLastActivity.delete(agencyId);
        this.emitter.removeAllListeners(this.agencyEventName(agencyId));
      }
    }
  }
}
