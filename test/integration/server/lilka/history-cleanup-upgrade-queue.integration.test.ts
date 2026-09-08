import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';

it('queues old processed cleanup versions without revisiting current or foreign completed stages', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [HistoryDeletionEntity], synchronize: true }).initialize();
  try {
    const principalId = randomUUID();
    const repository = db.getRepository(HistoryDeletionEntity);
    const make = (version: 5 | 6, owner = principalId, batchIds = [randomUUID()]) =>
      repository.save({
        principalId: owner,
        requestKey: randomUUID(),
        sourceIds: [],
        chronicleIds: [],
        batchIds,
        providerOperations: [],
        state: 'local-removed',
        executionCleanup: { version, state: 'tasks-processed', afterTaskId: '', checkpointsPurged: 2, snapshotsPurged: 1, tasksPurged: 3 },
      });
    const old = await make(5);
    const current = await make(6);
    await make(5, randomUUID());
    await make(5, principalId, []);
    const service = new HistoryDeletionService(db, { principal: async () => principalId } as any, {} as any);
    expect(await service.runnable()).toEqual([old.id]);
    expect((await repository.findOneByOrFail({ id: old.id })).executionCleanup?.tasksPurged).toBe(3);
    await repository.update(old.id, { executionCleanup: { ...old.executionCleanup!, version: 6 } });
    expect(await service.runnable()).toEqual([]);
    await repository.update(current.id, { executionCleanup: { ...current.executionCleanup!, state: 'waiting' } });
    expect(await service.runnable()).toEqual([current.id]);
  } finally {
    await db.destroy();
  }
});
