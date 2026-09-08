import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint-pointer.entity';
import { TraceRedactionService } from '@/server/lilka/execution-traces/domain/services/trace-redaction.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function matches(record: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean {
  return !where || Object.entries(where).every(([key, value]) => record[key] === value);
}

function fakeRepository<T extends Record<string, any>>(seed: T[] = []) {
  const rows = [...seed];
  return {
    rows,
    create: (value: Partial<T>) => ({ ...value }) as T,
    save: async (value: T) => {
      const now = new Date();
      const saved = { id: value.id ?? randomUUID(), createdAt: value.createdAt ?? now, updatedAt: now, ...value } as T;
      const index = rows.findIndex((item) => (item.id ? item.id === saved.id : item.ownerKey === saved.ownerKey));
      if (index >= 0) rows[index] = saved;
      else rows.push(saved);
      return saved;
    },
    findOne: async ({ where, order }: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'> }) => {
      const found = rows.filter((item) => matches(item, where));
      if (order) {
        const [key, direction] = Object.entries(order)[0] ?? [];
        if (key) found.sort((left, right) => (left[key] > right[key] ? 1 : -1) * (direction === 'DESC' ? -1 : 1));
      }
      return found[0] ?? null;
    },
    find: async ({ where, order }: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'> }) => {
      const found = rows.filter((item) => matches(item, where));
      if (order) {
        const [key, direction] = Object.entries(order)[0] ?? [];
        if (key) found.sort((left, right) => (left[key] > right[key] ? 1 : -1) * (direction === 'DESC' ? -1 : 1));
      }
      return found;
    },
  };
}

function createService() {
  const checkpoints = fakeRepository();
  const pointers = fakeRepository();
  const dataSource = {
    transaction: async (operation: (manager: { getRepository: (entity: unknown) => unknown }) => Promise<unknown>) =>
      operation({
        getRepository: (entity: { name?: string }) => {
          if (entity.name === 'ContextCheckpointEntity') return checkpoints;
          if (entity.name === 'ContextCheckpointPointerEntity') return pointers;
          return undefined;
        },
      }),
  };
  const service = new ContextCheckpointService(
    createPinoLoggerMock() as any,
    dataSource as any,
    checkpoints as any,
    pointers as any,
    new TraceRedactionService(),
  );
  return { service, checkpoints, pointers };
}

describe('ContextCheckpointService', () => {
  it('appends immutable versions and advances the active pointer', async () => {
    const { service, checkpoints } = createService();
    const ownerId = randomUUID();

    const first = await service.append({
      ownerType: 'conversation',
      ownerId,
      idempotencyKey: 'first',
      reason: 'threshold',
      sourceReferences: ['message:1'],
      summary: 'summary one',
    });
    const second = await service.append({
      ownerType: 'conversation',
      ownerId,
      idempotencyKey: 'second',
      reason: 'threshold',
      sourceReferences: ['message:2'],
      summary: 'summary two',
    });

    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    expect(second.previousCheckpointId).toBe(first.id);
    expect(await service.findActive('conversation', ownerId)).toMatchObject({ id: second.id });
    expect(checkpoints.rows).toHaveLength(2);
  });

  it('is idempotent and serializes concurrent writes for one owner', async () => {
    const { service, checkpoints } = createService();
    const ownerId = randomUUID();
    const input = {
      ownerType: 'execution' as const,
      ownerId,
      idempotencyKey: 'same-source-range',
      reason: 'mid-generation',
      sourceReferences: ['stream:1'],
      summary: 'same',
    };

    const [left, right] = await Promise.all([service.append(input), service.append(input)]);

    expect(left.id).toBe(right.id);
    expect(checkpoints.rows).toHaveLength(1);
  });

  it('records a failed checkpoint without moving the active pointer backward or forward', async () => {
    const { service } = createService();
    const ownerId = randomUUID();
    const active = await service.append({
      ownerType: 'execution',
      ownerId,
      idempotencyKey: 'completed',
      reason: 'threshold',
      sourceReferences: ['stream:1'],
      summary: 'usable',
    });
    const failed = await service.append({
      ownerType: 'execution',
      ownerId,
      idempotencyKey: 'failed',
      reason: 'summary-provider-failed',
      status: 'failed',
      sourceReferences: ['stream:2'],
      failure: new Error('provider unavailable'),
    });

    expect(failed.version).toBe(2);
    expect(await service.findActive('execution', ownerId)).toMatchObject({ id: active.id, version: 1 });
  });

  it('survives service restart with a real sqlite schema and active pointer', async () => {
    const dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ContextCheckpointEntity, ContextCheckpointPointerEntity],
      synchronize: true,
    }).initialize();
    try {
      const checkpoints = dataSource.getRepository(ContextCheckpointEntity);
      const pointers = dataSource.getRepository(ContextCheckpointPointerEntity);
      const firstService = new ContextCheckpointService(createPinoLoggerMock() as any, dataSource, checkpoints, pointers, new TraceRedactionService());
      const ownerId = randomUUID();
      const created = await firstService.append({
        ownerType: 'execution',
        ownerId,
        idempotencyKey: 'durable',
        reason: 'mid-generation',
        sourceReferences: ['stream:0:tool-call:one'],
        summary: 'durable summary',
      });

      const restartedService = new ContextCheckpointService(createPinoLoggerMock() as any, dataSource, checkpoints, pointers, new TraceRedactionService());

      expect(await restartedService.findActive('execution', ownerId)).toMatchObject({
        id: created.id,
        version: 1,
        summary: 'durable summary',
      });
    } finally {
      await dataSource.destroy();
    }
  });

  it('allocates unique monotonic versions across independent sqlite connections', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'lilka-checkpoint-race-'));
    const database = join(directory, 'checkpoints.sqlite');
    const firstDataSource = await new DataSource({
      type: 'sqlite',
      database,
      entities: [ContextCheckpointEntity, ContextCheckpointPointerEntity],
      synchronize: true,
    }).initialize();
    const secondDataSource = await new DataSource({
      type: 'sqlite',
      database,
      entities: [ContextCheckpointEntity, ContextCheckpointPointerEntity],
      synchronize: false,
    }).initialize();
    try {
      await firstDataSource.query('PRAGMA busy_timeout = 5000');
      await secondDataSource.query('PRAGMA busy_timeout = 5000');
      const firstService = new ContextCheckpointService(
        createPinoLoggerMock() as any,
        firstDataSource,
        firstDataSource.getRepository(ContextCheckpointEntity),
        firstDataSource.getRepository(ContextCheckpointPointerEntity),
        new TraceRedactionService(),
      );
      const secondService = new ContextCheckpointService(
        createPinoLoggerMock() as any,
        secondDataSource,
        secondDataSource.getRepository(ContextCheckpointEntity),
        secondDataSource.getRepository(ContextCheckpointPointerEntity),
        new TraceRedactionService(),
      );
      const ownerId = randomUUID();

      const [first, second] = await Promise.all([
        firstService.append({
          ownerType: 'execution',
          ownerId,
          idempotencyKey: 'connection-one',
          reason: 'race',
          sourceReferences: ['stream:tool-call:one'],
          summary: 'one',
        }),
        secondService.append({
          ownerType: 'execution',
          ownerId,
          idempotencyKey: 'connection-two',
          reason: 'race',
          sourceReferences: ['stream:tool-call:two'],
          summary: 'two',
        }),
      ]);

      expect([first.version, second.version].sort()).toEqual([1, 2]);
      expect(await firstService.findActive('execution', ownerId)).toMatchObject({ version: 2 });
    } finally {
      await secondDataSource.destroy();
      await firstDataSource.destroy();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
