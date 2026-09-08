import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryReassessmentApplicationService } from '@/server/lilka/memories/domain/services/history-reassessment-application.service';

for (const mode of ['normal', 'lost-response', 'conflict'] as const)
  it(`persists and reconciles provider application: ${mode}`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [CurationBatchEntity, MemoryCurationWriteEntity, HistoryDeletionEntity, HistorySourceEntity],
      synchronize: true,
    }).initialize();
    try {
      const owner = randomUUID(),
        batchId = randomUUID(),
        taskId = randomUUID(),
        writeId = randomUUID(),
        deletionId = randomUUID(),
        sourceId = randomUUID();
      const scope = { type: MemoryStoreScopeType.USER, id: owner };
      const batches = db.getRepository(CurationBatchEntity);
      const evidence = await db.getRepository(HistorySourceEntity).save({
        id: sourceId,
        principalId: owner,
        deviceId: randomUUID(),
        sourceKey: randomUUID(),
        kind: 'conversation',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'fixture',
        byteSize: 0,
        state: 'available',
      });
      await db.getRepository(MemoryCurationWriteEntity).save({
        id: writeId,
        taskId,
        triggerExecutionId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: scope.type,
        scopeId: owner,
        operation: 'memory_write_page',
        requestHash: randomUUID(),
        request: { path: 'fact.md', body: 'old' },
        sourceIds: [sourceId],
        status: 'completed',
      });
      await db.getRepository(HistoryDeletionEntity).save({
        id: deletionId,
        principalId: owner,
        requestKey: randomUUID(),
        sourceIds: [randomUUID()],
        chronicleIds: [],
        batchIds: [],
        state: 'provider-pending',
        providerOperations: [
          {
            writeId,
            backend: MemoryBackendKind.OPERATIONAL,
            scopeType: scope.type,
            scopeId: owner,
            removedSourceIds: [],
            retainedSourceIds: [sourceId],
            action: 'reassess',
            state: 'pending',
            residuals: 'not-inspected',
          },
        ],
      });
      const authority = { principalId: owner, target: scope, batchId, policyVersion: 1, leaseToken: randomUUID(), reassessment: { deletionId, writeId } };
      await batches.save({
        id: batchId,
        batchKey: randomUUID(),
        authority,
        purpose: 'memory',
        sources: [{ id: sourceId, kind: evidence.kind, hash: evidence.hash, observedAt: evidence.observedAt.toISOString(), localDate: evidence.localDate }],
        state: 'running',
        leaseToken: authority.leaseToken,
        leaseUntil: new Date(Date.now() + 60_000),
        reassessmentDecision: {
          input: { outcome: 'replace', content: 'new', sourceIds: [sourceId], reviewedSourceIds: [sourceId] },
          taskId,
          deletionId,
          writeId,
          agencyVersion: 'fixture',
          promptVersion: 'fixture',
          publishedAt: new Date().toISOString(),
        },
      });
      const reassessment = {
        authorizeTask: async (id: string) => {
          expect(id).toBe(taskId);
          return { authority, batch: await batches.findOneByOrFail({ id: batchId }), task: { id: taskId, triggerExecution: { id: taskId } } };
        },
      };
      let body = mode === 'conflict' ? 'external change' : 'old';
      let writes = 0;
      const gateway = {
        withStoreExclusive: async (input: any, work: () => Promise<unknown>) => {
          expect(input.scope).toEqual(scope);
          return work();
        },
        callTool: async (input: any) => {
          expect((await batches.findOneByOrFail({ id: batchId })).reassessmentApplication?.state).toBe('unknown');
          await input.beforeCall();
          expect(input.scope).toEqual(scope);
          expect(input.args.path).toBe('fact.md');
          if (input.name === 'memory_read_page') return { body };
          expect(input.name).toBe('memory_write_page');
          expect(input.access).toEqual(['write']);
          writes++;
          body = input.args.body;
          if (mode === 'lost-response') throw new Error('Private provider failure payload');
          return { success: true };
        },
      };
      const service = () => new HistoryReassessmentApplicationService(db, reassessment as any, {} as any, gateway as any);
      expect(await service().apply(taskId)).toEqual({ providerApplied: mode === 'normal' });
      const first = (await batches.findOneByOrFail({ id: batchId })).reassessmentApplication!;
      expect(first.state).toBe(mode === 'normal' ? 'applied' : 'unknown');
      expect(first.attempts).toBe(1);
      expect(JSON.stringify(first)).not.toContain('Private provider failure');
      expect(await service().apply(taskId)).toEqual({ providerApplied: mode !== 'conflict' });
      expect(writes).toBe(mode === 'conflict' ? 0 : 1);
      if (mode === 'normal') {
        await db.getRepository(MemoryCurationWriteEntity).update(writeId, { request: { path: 'fact.md', body: 'old' } });
        await db.getRepository(HistorySourceEntity).update(sourceId, { hash: 'b'.repeat(64) });
        await expect(service().apply(taskId, true)).rejects.toThrow('evidence changed before finalization');
        expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(1);
        expect((await db.getRepository(MemoryCurationWriteEntity).findOneByOrFail({ id: writeId })).supersededByBatchId).toBeNull();
        expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('running');
        await db.getRepository(HistorySourceEntity).update(sourceId, { hash: 'a'.repeat(64) });
        expect(await service().apply(taskId, true)).toEqual({ providerApplied: true });
        expect(writes).toBe(1);
        const finalized = await batches.findOneByOrFail({ id: batchId });
        expect(finalized.state).toBe('completed');
        expect(finalized.leaseToken).toBeNull();
        expect(finalized.reassessmentApplication?.finalizedAt).toBeDefined();
        const audits = await db.getRepository(MemoryCurationWriteEntity).find();
        expect(audits).toHaveLength(2);
        expect(audits.find((row) => row.id === writeId)?.supersededByBatchId).toBe(batchId);
        const active = audits.find((row) => row.id !== writeId)!;
        expect(active.sourceIds).toEqual([sourceId]);
        expect(active.request).toEqual({ path: 'fact.md', body: 'new' });
        expect(active.supersededByBatchId).toBeNull();
        const deletion = await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletionId });
        expect(deletion.providerOperations[0]!.state).toBe('reassessed');
        expect(deletion.providerOperations[0]!.residuals).toBe('not-inspected');
        expect(deletion.state).toBe('provider-pending');
      }
      const latest = await batches.findOneByOrFail({ id: batchId });
      expect(latest.state).toBe(mode === 'normal' ? 'completed' : 'running');
      expect(latest.reassessmentApplication?.attempts).toBe(mode === 'normal' ? 4 : 2);
      if (mode === 'conflict') expect(latest.reassessmentApplication?.errorCode).toBe('REASSESSMENT_PROVIDER_CONFLICT');
      await db.getRepository(MemoryCurationWriteEntity).update(writeId, { request: { path: 'redirected.md', body: 'old' } });
      await expect(service().apply(taskId)).rejects.toThrow(mode === 'normal' ? 'reservation changed' : 'operation changed after reservation');
      expect(writes).toBe(mode === 'conflict' ? 0 : 1);
    } finally {
      await db.destroy();
    }
  });
