import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { MemoryBackendKind } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';

it('resumes unverified investigative WAL cleanup and uninspected operational checkpoints', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [HistoryDeletionEntity] }).initialize();
  try {
    const principal = randomUUID();
    const repo = db.getRepository(HistoryDeletionEntity);
    const expected: string[] = [];
    for (const [backend, state] of [
      [MemoryBackendKind.INVESTIGATIVE, undefined],
      [MemoryBackendKind.INVESTIGATIVE, 'unknown'],
      [MemoryBackendKind.INVESTIGATIVE, 'verified'],
      [MemoryBackendKind.OPERATIONAL, undefined],
    ] as const) {
      const row = await repo.save(
        repo.create({
          principalId: principal,
          requestKey: randomUUID(),
          sourceIds: [],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: randomUUID(),
              backend,
              scopeType: 'user',
              scopeId: principal,
              removedSourceIds: [],
              retainedSourceIds: [],
              action: 'remove',
              state: 'logical-removed',
              residuals: 'not-inspected',
              absenceVerifiedAt: new Date().toISOString(),
              ...(state ? { walCleanup: { state, idRecipe: 'v3' } } : {}),
            },
          ],
        }),
      );
      if (backend === MemoryBackendKind.OPERATIONAL || state !== 'verified') expected.push(row.id);
      if (state === 'verified') {
        const legacy = await repo.save(
          repo.create({
            ...row,
            id: undefined,
            requestKey: randomUUID(),
            providerOperations: [{ ...row.providerOperations[0]!, walCleanup: { state: 'verified' } }],
          }),
        );
        expected.push(legacy.id);
      }
    }
    const service = new HistoryDeletionService(db, { principal: async () => principal } as any, {} as any);
    expect((await service.runnable()).sort()).toEqual(expected.sort());
    for (const residuals of ['not-inspected', 'present', 'absent'] as const) {
      const row = await repo.save(
        repo.create({
          principalId: principal,
          requestKey: randomUUID(),
          sourceIds: [],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: randomUUID(),
              backend: MemoryBackendKind.OPERATIONAL,
              scopeType: 'user',
              scopeId: principal,
              removedSourceIds: [],
              retainedSourceIds: [],
              action: 'reassess',
              state: 'reassessed',
              residuals,
            },
          ],
        }),
      );
      const ids = await service.runnable();
      if (residuals === 'not-inspected') expect(ids).toContain(row.id);
      else expect(ids).not.toContain(row.id);
      if (residuals === 'present') {
        row.providerOperations[0]!.sqlCleanup = {
          version: 1,
          state: 'unknown',
          beforeHash: 'a'.repeat(64),
          afterHash: 'b'.repeat(64),
          removedPageIds: ['c'.repeat(32)],
          reservedAt: new Date().toISOString(),
        };
        await repo.save(row);
        expect(await service.runnable()).toContain(row.id);
        row.providerOperations[0]!.sqlCleanup!.state = 'processed';
        await repo.save(row);
        expect(await service.runnable()).not.toContain(row.id);
        await repo.update(row.id, { errorCode: 'SQL_CLEANUP_PENDING' });
        expect(await service.runnable()).toContain(row.id);
        await repo.update(row.id, { errorCode: null });
      }
    }
  } finally {
    await db.destroy();
  }
});

it('rotates stalled deletion requests durably and excludes non-actionable or other-owner requests', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [HistoryDeletionEntity] }).initialize();
  try {
    const principal = randomUUID();
    const repo = db.getRepository(HistoryDeletionEntity);
    const ids: string[] = [];
    for (let index = 0; index < 12; index++) {
      const row = await repo.save(
        repo.create({
          principalId: principal,
          requestKey: randomUUID(),
          sourceIds: [],
          chronicleIds: [],
          batchIds: [],
          providerOperations: [],
          state: 'pending',
          errorCode: null,
          updatedAt: new Date(1000000 + index * 1000),
        }),
      );
      ids.push(row.id);
    }
    for (const [owner, state] of [
      [randomUUID(), 'pending'],
      [principal, 'local-removed'],
      [principal, 'provider-pending'],
    ] as const) {
      await repo.save(
        repo.create({
          principalId: owner,
          requestKey: randomUUID(),
          sourceIds: [],
          chronicleIds: [],
          batchIds: [],
          providerOperations: [],
          state,
          errorCode: null,
          updatedAt: new Date(0),
        }),
      );
    }
    const service = new HistoryDeletionService(db, { principal: async () => principal } as any, {} as any);
    expect(await service.runnable()).toEqual(ids.slice(0, 10));
    // Restart uses the persisted selection time, not a process-local cursor.
    const restarted = new HistoryDeletionService(db, { principal: async () => principal } as any, {} as any);
    const next = await restarted.runnable();
    expect(next.slice(0, 2)).toEqual(ids.slice(10));
    expect(next).toHaveLength(10);
    expect((await repo.findOneByOrFail({ id: ids[0] })).state).toBe('pending');
    const executionOnly = await repo.save({
      principalId: principal,
      requestKey: randomUUID(),
      sourceIds: [],
      chronicleIds: [],
      batchIds: [randomUUID()],
      providerOperations: [],
      state: 'local-removed',
      updatedAt: new Date(0),
    });
    expect(await restarted.runnable()).toContain(executionOnly.id);
    await repo.update(executionOnly.id, {
      executionCleanup: {
        version: 5,
        state: 'tasks-processed',
        afterTaskId: '',
        checkpointsPurged: 1,
        snapshotsPurged: 1,
        messagesPurged: 1,
        responsesPurged: 1,
        eventsPurged: 1,
        tasksPurged: 1,
      },
    });
    expect(await restarted.runnable()).toContain(executionOnly.id);
    await repo.update(executionOnly.id, {
      executionCleanup: {
        version: 6,
        state: 'tasks-processed',
        afterTaskId: '',
        checkpointsPurged: 1,
        snapshotsPurged: 1,
        messagesPurged: 1,
        responsesPurged: 1,
        eventsPurged: 1,
        tasksPurged: 1,
        modelCallsPurged: 1,
      },
    });
    expect(await restarted.runnable()).not.toContain(executionOnly.id);
  } finally {
    await db.destroy();
  }
});
