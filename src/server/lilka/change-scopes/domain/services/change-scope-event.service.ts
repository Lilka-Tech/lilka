import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { ChangeScopeEventEntity } from '../entities/change-scope-event.entity';
import { ChangeScopeEventType } from '../enums/change-scope.enum';
import { ChangeScopeEventRepository } from '../repositories/change-scope-event.repository';

@Injectable()
export class ChangeScopeEventService {
  private readonly emitter = new EventEmitter();
  private readonly projectQueues = new Map<string, Promise<void>>();

  constructor(private readonly events: ChangeScopeEventRepository) {
    this.emitter.setMaxListeners(200);
  }

  async publish(input: {
    projectId: string;
    scopeId: string;
    type: ChangeScopeEventType;
    idempotencyKey: string;
    payload?: Record<string, unknown> | null;
    occurredAt?: Date;
  }): Promise<ChangeScopeEventEntity> {
    const existing = await this.events.findByIdempotencyKey(input.idempotencyKey);
    if (existing) return existing;

    let result!: ChangeScopeEventEntity;
    await this.runProjectExclusive(input.projectId, async () => {
      const raced = await this.events.findByIdempotencyKey(input.idempotencyKey);
      if (raced) {
        result = raced;
        return;
      }
      result = await this.events.create({
        ...input,
        sequence: await this.events.nextSequence(input.projectId),
        occurredAt: input.occurredAt ?? new Date(),
      });
      this.emitter.emit(this.eventName(input.projectId), result);
    });
    return result;
  }

  async *subscribe(projectId: string, fromSequence = 0, signal?: AbortSignal): AsyncGenerator<ChangeScopeEventEntity> {
    let cursor = Math.max(0, fromSequence);
    for (const event of await this.events.findAfter(projectId, cursor)) {
      cursor = event.sequence;
      yield event;
    }

    const iterator = on(this.emitter, this.eventName(projectId), { signal }) as AsyncIterableIterator<[ChangeScopeEventEntity]>;
    try {
      for await (const [event] of iterator) {
        if (event.sequence <= cursor) continue;
        cursor = event.sequence;
        yield event;
      }
    } catch (error) {
      if (!signal?.aborted) throw error;
    } finally {
      await iterator.return?.(undefined);
    }
  }

  private async runProjectExclusive(projectId: string, operation: () => Promise<void>): Promise<void> {
    const previous = this.projectQueues.get(projectId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    this.projectQueues.set(projectId, tail);
    await previous.catch(() => undefined);
    try {
      await operation();
    } finally {
      release();
      if (this.projectQueues.get(projectId) === tail) this.projectQueues.delete(projectId);
    }
  }

  private eventName(projectId: string): string {
    return `project:${projectId}`;
  }
}
