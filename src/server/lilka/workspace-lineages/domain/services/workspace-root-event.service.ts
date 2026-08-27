import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { WorkspaceRootEventEntity } from '../entities/workspace-root-event.entity';

@Injectable()
export class WorkspaceRootEventService {
  private readonly emitter = new EventEmitter();
  private readonly queues = new Map<string, Promise<void>>();
  constructor(@InjectRepository(WorkspaceRootEventEntity) private readonly repository: Repository<WorkspaceRootEventEntity>) {
    this.emitter.setMaxListeners(200);
  }

  async publish(input: Omit<WorkspaceRootEventEntity, 'id' | 'sequence' | 'occurredAt' | 'createdAt'> & { occurredAt?: Date }) {
    const existing = await this.repository.findOne({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return existing;
    let result!: WorkspaceRootEventEntity;
    await this.exclusive(input.projectId, async () => {
      const raced = await this.repository.findOne({ where: { idempotencyKey: input.idempotencyKey } });
      if (raced) {
        result = raced;
        return;
      }
      const latest = await this.repository.findOne({ where: { projectId: input.projectId }, order: { sequence: 'DESC' } });
      result = await this.repository.save(
        this.repository.create({ ...input, sequence: (latest?.sequence ?? 0) + 1, occurredAt: input.occurredAt ?? new Date() }),
      );
      this.emitter.emit(input.projectId, result);
    });
    return result;
  }

  async *subscribe(projectId: string, fromSequence = 0, signal?: AbortSignal) {
    let cursor = fromSequence;
    for (const event of await this.repository.find({ where: { projectId, sequence: MoreThan(cursor) }, order: { sequence: 'ASC' } })) {
      cursor = event.sequence;
      yield event;
    }
    const iterator = on(this.emitter, projectId, { signal }) as AsyncIterableIterator<[WorkspaceRootEventEntity]>;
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

  private async exclusive(key: string, operation: () => Promise<void>) {
    const previous = this.queues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    this.queues.set(key, tail);
    await previous.catch(() => undefined);
    try {
      await operation();
    } finally {
      release();
      if (this.queues.get(key) === tail) this.queues.delete(key);
    }
  }
}
