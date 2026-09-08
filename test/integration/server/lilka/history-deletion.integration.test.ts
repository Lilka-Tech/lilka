import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';
import { HistoryProviderDeletionService } from '@/server/lilka/memories/domain/services/history-provider-deletion.service';
import { HistoryDeletionResponseSchema } from '@/server/lilka/memories/inbound/dtos/history-deletion.dto';
import { HistoryDeletionRouter } from '@/server/lilka/memories/inbound/routers/history-deletion.router';
import { HistoryDeletionSchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-deletion-schema-migration.seed';

it('persists deletion intent and revokes evidence atomically without claiming provider erasure', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [HistoryDeletionEntity, HistorySourceEntity, ChronicleEntity, CurationBatchEntity, MemoryCurationWriteEntity],
  }).initialize();
  try {
    const migration = new HistoryDeletionSchemaMigrationSeed(db);
    await migration.onApplicationBootstrap();
    await migration.onApplicationBootstrap();
    const owner = randomUUID();
    let principal = owner;
    let diskFailure = true;
    const remove = mock(async () => {
      if (diskFailure) throw new Error('Sensitive native path and content');
    });
    const service = new HistoryDeletionService(db, { principal: async () => principal } as any, { remove } as any);
    const sourceRepo = db.getRepository(HistorySourceEntity);
    const makeSource = (principalId: string) =>
      sourceRepo.save(
        sourceRepo.create({
          principalId,
          deviceId: randomUUID(),
          sourceKey: randomUUID(),
          kind: 'computer-history',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(),
          localDate: '2026-09-07',
          textPath: 'private.events.json',
          byteSize: 10,
          state: 'available',
        }),
      );
    const removed = await makeSource(owner);
    const retained = await makeSource(owner);
    const other = await makeSource(randomUUID());
    const reference = (source: HistorySourceEntity) => ({
      id: source.id,
      kind: source.kind,
      hash: source.hash,
      observedAt: source.observedAt.toISOString(),
      localDate: source.localDate,
    });
    const batchId = randomUUID();
    const batch = await db.getRepository(CurationBatchEntity).save({
      id: batchId,
      batchKey: randomUUID(),
      purpose: 'memory',
      authority: { principalId: owner, target: { type: MemoryStoreScopeType.USER, id: owner }, batchId, policyVersion: 1 },
      sources: [reference(removed), reference(retained)],
      state: 'running',
      leaseToken: randomUUID(),
      leaseUntil: new Date(Date.now() + 300000),
    });
    const writes = db.getRepository(MemoryCurationWriteEntity);
    await db.getRepository(CurationBatchEntity).update(batch.id, {
      reassessmentDecision: {
        input: { outcome: 'replace', content: 'Private proposed replacement', sourceIds: [removed.id], reviewedSourceIds: [removed.id, retained.id] },
        taskId: randomUUID(),
        deletionId: randomUUID(),
        writeId: randomUUID(),
        agencyVersion: 'fixture',
        promptVersion: 'fixture',
        publishedAt: new Date().toISOString(),
      },
    });
    const base = {
      taskId: randomUUID(),
      triggerExecutionId: randomUUID(),
      batchId,
      scopeType: MemoryStoreScopeType.USER,
      scopeId: owner,
      operation: 'write',
      requestHash: randomUUID(),
      status: 'completed' as const,
    };
    await writes.save({
      ...base,
      backend: MemoryBackendKind.OPERATIONAL,
      operation: 'memory_write_page',
      request: { path: 'history/fact.md', body: 'Synthetic fact' },
      sourceIds: [removed.id],
    });
    await writes.save({ ...base, taskId: randomUUID(), backend: MemoryBackendKind.INVESTIGATIVE, sourceIds: [removed.id, retained.id] });
    const laterBatchId = randomUUID();
    await db.getRepository(CurationBatchEntity).save({
      id: laterBatchId,
      batchKey: randomUUID(),
      purpose: 'chronicle',
      authority: { ...batch.authority, batchId: laterBatchId },
      sources: [reference(retained)],
      state: 'running',
      leaseToken: randomUUID(),
      leaseUntil: new Date(Date.now() + 300000),
    });
    const chronicle = await db.getRepository(ChronicleEntity).save({
      scopeType: MemoryStoreScopeType.USER,
      scopeId: owner,
      localDate: removed.localDate,
      revision: 1,
      summary: 'Private derived content',
      sources: [reference(removed)],
      batchId: laterBatchId,
      taskId: randomUUID(),
      agencyVersion: '1',
      promptVersion: '1',
    });
    const foreignChronicle = await db.getRepository(ChronicleEntity).save({ ...chronicle, id: randomUUID(), scopeId: randomUUID() });
    const unrelatedChronicle = await db.getRepository(ChronicleEntity).save({ ...chronicle, id: randomUUID(), revision: 2, sources: [reference(retained)] });

    await expect(service.request([removed.id, other.id])).rejects.toThrow('not authorized');
    expect(await db.getRepository(HistoryDeletionEntity).count()).toBe(0);
    expect((await sourceRepo.findOneByOrFail({ id: removed.id })).state).toBe('available');
    const result = await service.request([removed.id]);
    expect(result.batchIds).toContain(laterBatchId);
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: laterBatchId })).state).toBe('cancelled');
    expect(await service.runnable()).toEqual([result.id]);
    const routerProviders = { removeRecords: mock(async () => {}), reconcileRecords: mock(async () => {}) };
    const router = new HistoryDeletionRouter(service, routerProviders as any);
    await expect(router.request({ sourceIds: [removed.id], acknowledgeIncompleteErasure: false } as any)).rejects.toThrow();
    const publicResult = await router.request({ sourceIds: [removed.id], acknowledgeIncompleteErasure: true });
    expect(HistoryDeletionResponseSchema.parse(publicResult).completeErasureVerified).toBe(false);
    expect(publicResult.id).toBe(result.id);
    expect(JSON.stringify(publicResult)).not.toContain('Synthetic fact');
    expect(JSON.stringify(publicResult)).not.toContain('history/fact.md');
    expect(JSON.stringify(publicResult)).not.toContain(owner);
    expect((await router.list({ offset: 0 })).items.map((item) => item.id)).toEqual([result.id]);
    expect(result.state).toBe('pending');
    expect(result.chronicleIds).toEqual([chronicle.id]);
    expect((await db.getRepository(ChronicleEntity).find()).map((item) => item.id).sort()).toEqual([foreignChronicle.id, unrelatedChronicle.id].sort());
    expect(result.providerOperations.map((op) => op.action).sort()).toEqual(['reassess', 'remove']);
    expect(result.providerOperations.every((op) => op.state === 'pending' && op.residuals === 'not-inspected')).toBe(true);
    expect(result.providerOperations.find((op) => op.action === 'reassess')?.retainedSourceIds).toEqual([retained.id]);
    expect((await sourceRepo.findOneByOrFail({ id: removed.id })).state).toBe('deleted');
    expect((await sourceRepo.findOneByOrFail({ id: retained.id })).state).toBe('available');
    const revoked = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id });
    expect(revoked.state).toBe('cancelled');
    expect(revoked.leaseToken).toBeNull();
    expect(revoked.reassessmentDecision).toBeNull();
    expect((await service.request([removed.id, removed.id])).id).toBe(result.id);
    // Persisted status remains readable through a new service instance.
    const restarted = new HistoryDeletionService(db, { principal: async () => principal } as any, { remove } as any);
    expect((await restarted.status(result.id)).providerOperations).toEqual(result.providerOperations);
    const failed = await restarted.removeLocalArtifacts(result.id);
    expect(failed.state).toBe('pending');
    expect(failed.errorCode).toBe('LOCAL_DELETION_RETRY_REQUIRED');
    expect((await sourceRepo.findOneByOrFail({ id: removed.id })).textPath).toBe('private.events.json');
    diskFailure = false;
    const resumed = await restarted.removeLocalArtifacts(result.id);
    expect(resumed.state).toBe('provider-pending');
    expect(resumed.errorCode).toBeNull();
    expect((await sourceRepo.findOneByOrFail({ id: removed.id })).byteSize).toBe(0);
    expect(remove).toHaveBeenCalledTimes(2);
    await restarted.removeLocalArtifacts(result.id);
    expect(remove).toHaveBeenCalledTimes(2);
    const callTool = mock(async (input: any) => {
      const persisted = await restarted.status(result.id);
      expect(persisted.providerOperations.find((item) => item.backend === MemoryBackendKind.OPERATIONAL)?.state).toBe('unknown');
      expect(input.scope).toEqual({ type: 'user', id: owner });
      if (input.name === 'memory_read_page') return { body: 'Synthetic fact' };
      expect(input.name).toBe('memory_delete_page');
      expect(input.access).toEqual(['forget']);
      return { success: true };
    });
    const providers = new HistoryProviderDeletionService(
      db,
      restarted,
      { principal: async () => principal } as any,
      { callTool, withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work() } as any,
    );
    const logical = await providers.removeRecords(result.id);
    expect(logical.state).toBe('provider-pending');
    expect(logical.providerOperations.find((item) => item.backend === MemoryBackendKind.OPERATIONAL)?.state).toBe('logical-removed');
    expect(logical.providerOperations.every((item) => item.residuals === 'not-inspected')).toBe(true);
    await providers.removeRecords(result.id);
    expect(callTool).toHaveBeenCalledTimes(2);
    const laterDeletion = await restarted.request([retained.id]);
    expect(laterDeletion.providerOperations[0]?.action).toBe('remove');
    expect(laterDeletion.providerOperations[0]?.retainedSourceIds).toEqual([]);
    principal = other.principalId;
    expect(await service.runnable()).toEqual([]);
    expect((await router.list({ offset: 0 })).items).toEqual([]);
    await expect(router.status({ id: result.id })).rejects.toThrow('unavailable');
    await expect(router.resume({ id: result.id })).rejects.toThrow('reconciliation');
    expect(routerProviders.removeRecords).not.toHaveBeenCalled();
    expect(routerProviders.reconcileRecords).not.toHaveBeenCalled();
    await expect(restarted.status(result.id)).rejects.toThrow('not authorized');
    await expect(restarted.request([removed.id])).rejects.toThrow('not authorized');
  } finally {
    await db.destroy();
  }
});

for (const mode of ['sequential', 'together'] as const)
  it(`handles ${mode} deletion across batches and isolates equal paths in other stores`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HistoryDeletionEntity, HistorySourceEntity, ChronicleEntity, CurationBatchEntity, MemoryCurationWriteEntity],
    }).initialize();
    try {
      const principalId = randomUUID();
      const sourceRepo = db.getRepository(HistorySourceEntity);
      const sources = await sourceRepo.save(
        [0, 1].map(() =>
          sourceRepo.create({
            principalId,
            deviceId: randomUUID(),
            sourceKey: randomUUID(),
            kind: 'computer-history',
            policyVersion: 1,
            hash: 'a'.repeat(64),
            observedAt: new Date(),
            localDate: '2026-09-07',
            textPath: 'fixture.events.json',
            byteSize: 1,
            state: 'available',
          }),
        ),
      );
      for (const source of sources) {
        const batchId = randomUUID();
        await db.getRepository(CurationBatchEntity).save({
          id: batchId,
          batchKey: randomUUID(),
          purpose: 'memory',
          authority: { principalId, target: { type: MemoryStoreScopeType.USER, id: principalId }, batchId, policyVersion: 1 },
          sources: [{ id: source.id, hash: source.hash, kind: source.kind, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
          state: 'completed',
        });
        await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          batchId,
          backend: MemoryBackendKind.OPERATIONAL,
          scopeType: MemoryStoreScopeType.USER,
          scopeId: principalId,
          operation: 'memory_write_page',
          requestHash: randomUUID(),
          request: { path: 'facts/shared.md', body: 'Same fact' },
          sourceIds: [source.id],
          status: 'completed',
        });
      }
      await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        scopeId: randomUUID(),
        operation: 'memory_write_page',
        requestHash: randomUUID(),
        request: { path: 'facts/shared.md', body: 'Unrelated fact' },
        sourceIds: [randomUUID()],
        status: 'completed',
      });
      const historicalBatch = (await db.getRepository(CurationBatchEntity).find())[0]!;
      const historical = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        batchId: historicalBatch.id,
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        scopeId: principalId,
        operation: 'memory_write_page',
        requestHash: randomUUID(),
        request: { path: 'facts/shared.md', body: 'Superseded fact' },
        sourceIds: [sources[0]!.id, randomUUID()],
        status: 'completed',
        supersededByBatchId: randomUUID(),
      });
      const service = new HistoryDeletionService(db, { principal: async () => principalId } as any, { remove: async () => {} } as any);
      if (mode === 'together') {
        const combined = await service.request(sources.map((source) => source.id));
        expect(combined.providerOperations).toHaveLength(1);
        expect(combined.providerOperations[0]?.writeIds).toHaveLength(2);
        expect(combined.providerOperations[0]?.writeIds).not.toContain(historical.id);
        expect(combined.providerOperations[0]?.removedSourceIds).toEqual(sources.map((source) => source.id).sort());
        expect(combined.providerOperations[0]?.action).toBe('remove');
        expect(combined.providerOperations[0]?.retainedSourceIds).toEqual([]);
        await service.removeLocalArtifacts(combined.id);
        const callTool = mock(async (input: any) => (input.name === 'memory_read_page' ? { body: 'Same fact' } : { success: true }));
        const worker = new HistoryProviderDeletionService(
          db,
          service,
          {} as any,
          {
            callTool,
            withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
          } as any,
        );
        const processed = await worker.removeRecords(combined.id);
        expect(processed.providerOperations[0]?.state).toBe('logical-removed');
        expect(callTool).toHaveBeenCalledTimes(2);
        expect(callTool.mock.calls.filter(([input]) => input.name === 'memory_delete_page')).toHaveLength(1);
        return;
      }
      const first = await service.request([sources[0]!.id]);
      expect(first.providerOperations).toHaveLength(1);
      expect(first.providerOperations[0]?.action).toBe('reassess');
      expect(first.providerOperations[0]?.retainedSourceIds).toEqual([sources[1]!.id]);
      const second = await service.request([sources[1]!.id]);
      expect(second.providerOperations[0]?.action).toBe('remove');
      expect(second.providerOperations[0]?.retainedSourceIds).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
