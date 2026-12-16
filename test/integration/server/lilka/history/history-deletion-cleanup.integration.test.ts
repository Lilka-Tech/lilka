import 'reflect-metadata';
import { describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';
import { removeUnreferencedHistorySnapshotBodies } from '@/server/lilka/memories/domain/services/history-orphan-snapshot-bodies';
import { historyPrivateTaskInventory } from '@/server/lilka/memories/domain/services/history-private-task-inventory';
import { HistoryProviderDeletionService } from '@/server/lilka/memories/domain/services/history-provider-deletion.service';
import { purgeHistoryTaskCheckpoints } from '@/server/lilka/memories/domain/services/history-task-checkpoint-purge';
import { purgeHistoryTaskEvents } from '@/server/lilka/memories/domain/services/history-task-event-purge';
import { purgeHistoryTaskMessages } from '@/server/lilka/memories/domain/services/history-task-message-purge';
import { purgeHistoryTaskModelCalls } from '@/server/lilka/memories/domain/services/history-task-model-call-purge';
import { purgeHistoryTaskPayloads } from '@/server/lilka/memories/domain/services/history-task-payload-purge';
import { purgeHistoryTaskResponses } from '@/server/lilka/memories/domain/services/history-task-response-purge';
import { purgeHistoryTaskSnapshots } from '@/server/lilka/memories/domain/services/history-task-snapshot-purge';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { reconcileOperationalSqlCleanup, reserveOperationalSqlCleanup } from '@/server/lilka/memories/domain/services/operational-sql-cleanup-intent';
import { forgetOperationalHistoricalVersion } from '@/server/lilka/memories/domain/services/operational-version-forgetting';
import { HistoryJournalInputSchema, HistoryJournalOutputSchema } from '@/server/lilka/memories/inbound/dtos/history.dto';
import { HistoryDeletionResponseSchema } from '@/server/lilka/memories/inbound/dtos/history-deletion.dto';
import { HistoryDeletionRouter } from '@/server/lilka/memories/inbound/routers/history-deletion.router';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-pointer.entity';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { createHistoryHarness } from '../../../../harnesses/history.harness';
import { createLilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';

describe('history-deletion', () => {
  it('persists deletion intent and revokes evidence atomically without claiming provider erasure', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const owner = harness.getPrincipal();
      let principal = owner;
      let diskFailure = true;
      const remove = mock(async () => {
        if (diskFailure) throw new Error('Sensitive native path and content');
      });
      const service = new HistoryDeletionService(db, { principal: async () => principal } as any, { remove } as any);
      const sourceRepo = db.getRepository(HistorySourceEntity);
      const makeSource = (principalId: string) =>
        harness.seedSource({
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
        });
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
      await harness.close();
    }
  });

  for (const mode of ['sequential', 'together'] as const) {
    it(`handles ${mode} deletion across batches and isolates equal paths in other stores`, async () => {
      const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
      try {
        const db = harness.dataSource;
        const principalId = harness.getPrincipal();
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
        await harness.close();
      }
    });
  }
});

describe('history-deletion-fairness', () => {
  it('resumes unverified investigative WAL cleanup and uninspected operational checkpoints', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principal = harness.getPrincipal();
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
      await harness.close();
    }
  });

  it('rotates stalled deletion requests durably and excludes non-actionable or other-owner requests', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principal = harness.getPrincipal();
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
      await harness.close();
    }
  });
});

describe('history-cleanup-upgrade-queue', () => {
  it('queues old processed cleanup versions without revisiting current or foreign completed stages', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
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
      await harness.close();
    }
  });
});

describe('history-execution-journal', () => {
  it('pages the owned batch journal and rejects foreign scope and account changes', async () => {
    const dbHarness = await createLilkaDbHarness({ entities: [CurationBatchEntity] });
    const db = dbHarness.dataSource;
    try {
      await db.query('CREATE TABLE task_entity(id TEXT, projectId TEXT, userProfileId TEXT, triggerExecution TEXT)');
      await db.query('CREATE TABLE execution_trace_entity(id TEXT, projectId TEXT, principalId TEXT, taskId TEXT)');
      await db.query('CREATE TABLE trace_event_entity(id TEXT, traceId TEXT, sequence INTEGER, type TEXT, occurredAt TEXT, payload TEXT)');
      const principalId = randomUUID();
      const batchId = randomUUID();
      const taskId = randomUUID();
      const traceId = randomUUID();
      const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
      await db
        .getRepository(CurationBatchEntity)
        .save({ id: batchId, batchKey: randomUUID(), purpose: 'chronicle', authority: authority as any, sources: [], state: 'completed' });
      await db.query('INSERT INTO task_entity VALUES (?,NULL,?,?)', [taskId, principalId, JSON.stringify({ curation: authority })]);
      await db.query('INSERT INTO execution_trace_entity VALUES (?,NULL,?,?)', [traceId, principalId, taskId]);
      for (let sequence = 1; sequence <= 52; sequence++)
        await db.query('INSERT INTO trace_event_entity VALUES (?,?,?,?,?,?)', [
          randomUUID(),
          traceId,
          sequence,
          'task.event',
          '2026-09-07 12:00:00',
          'PRIVATE_SENTINEL',
        ]);
      const service = new HistoryService(db, {} as any, {} as any);
      let currentPrincipal = principalId;
      service.principal = async () => currentPrincipal;
      service.assertProject = async () => {
        throw new Error('Project denied');
      };
      const first = await service.executionJournal({ batchId });
      expect(HistoryJournalOutputSchema.safeParse(first).success).toBe(true);
      expect(first.events).toHaveLength(50);
      expect(first.nextCursor).toEqual({ traceId, sequence: 50 });
      expect(JSON.stringify(first)).not.toContain('PRIVATE_SENTINEL');
      const second = await service.executionJournal({ batchId, cursor: first.nextCursor! });
      expect(second.events.map((event) => event.sequence)).toEqual([51, 52]);
      expect(second.nextCursor).toBeNull();
      currentPrincipal = randomUUID();
      await expect(service.executionJournal({ batchId })).rejects.toThrow('not found');
      currentPrincipal = principalId;
      await expect(service.executionJournal({ batchId, projectId: randomUUID() })).rejects.toThrow('Project denied');
      await db.query('UPDATE execution_trace_entity SET principalId = ?', [randomUUID()]);
      expect((await service.executionJournal({ batchId })).events).toHaveLength(0);
      await db.query('UPDATE execution_trace_entity SET principalId = ?', [principalId]);
      let principalReads = 0;
      service.principal = async () => (++principalReads === 1 ? principalId : randomUUID());
      await expect(service.executionJournal({ batchId })).rejects.toThrow('account changed');
      expect(HistoryJournalInputSchema.safeParse({ batchId, principalId }).success).toBe(false);
      expect(HistoryJournalInputSchema.safeParse({ batchId, cursor: { traceId, sequence: -1 } }).success).toBe(false);
      service.principal = async () => principalId;
      const projectId = randomUUID();
      const projectBatchId = randomUUID();
      const projectTaskId = randomUUID();
      const projectTraceId = randomUUID();
      const projectAuthority = { principalId, batchId: projectBatchId, target: { type: 'project', id: projectId } };
      await db
        .getRepository(CurationBatchEntity)
        .save({ id: projectBatchId, batchKey: randomUUID(), purpose: 'chronicle', authority: projectAuthority as any, sources: [], state: 'completed' });
      await db.query('INSERT INTO task_entity VALUES (?,?,?,?)', [projectTaskId, projectId, principalId, JSON.stringify({ curation: projectAuthority })]);
      await db.query('INSERT INTO execution_trace_entity VALUES (?,?,NULL,?)', [projectTraceId, projectId, projectTaskId]);
      await db.query('INSERT INTO trace_event_entity VALUES (?,?,?,?,?,?)', [
        randomUUID(),
        projectTraceId,
        1,
        'task.started',
        '2026-09-07 12:00:00',
        'PROJECT_PRIVATE_SENTINEL',
      ]);
      service.assertProject = async (id) => {
        if (id !== projectId) throw new Error('Project denied');
        return { id } as any;
      };
      const projectPage = await service.executionJournal({ batchId: projectBatchId, projectId });
      expect(projectPage.events.map((event) => event.taskId)).toEqual([projectTaskId]);
      expect(JSON.stringify(projectPage)).not.toContain('PROJECT_PRIVATE_SENTINEL');
      await expect(service.executionJournal({ batchId: projectBatchId })).rejects.toThrow('not found');
      await expect(service.executionJournal({ batchId, projectId })).rejects.toThrow('not found');
      let projectChecks = 0;
      service.assertProject = async (id) => {
        if (++projectChecks > 1) throw new Error('Project revoked');
        return { id } as any;
      };
      await expect(service.executionJournal({ batchId: projectBatchId, projectId })).rejects.toThrow('Project revoked');
    } finally {
      await dbHarness.close();
    }
  });
});

describe('history-model-call-purge', () => {
  it('bounds model metadata cleanup, rolls back and preserves foreign and active tasks', async () => {
    const dbHarness = await createLilkaDbHarness({ entities: [ExecutionModelCallEntity] });
    const db = dbHarness.dataSource;
    try {
      await db.query('CREATE TABLE history_deletion_entity(id TEXT, principalId TEXT, batchIds TEXT)');
      await db.query('CREATE TABLE curation_batch_entity(id TEXT, authority TEXT, state TEXT)');
      await db.query('CREATE TABLE task_entity(id TEXT, status TEXT, executionRunnerId TEXT, triggerExecution TEXT)');
      await db.query('CREATE TABLE execution_trace_entity(id TEXT, taskId TEXT)');
      const principalId = randomUUID();
      const operationId = randomUUID();
      const batchId = randomUUID();
      const taskId = randomUUID();
      const traceId = randomUUID();
      const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
      await db.query('INSERT INTO history_deletion_entity VALUES (?,?,?)', [operationId, principalId, JSON.stringify([batchId])]);
      await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
      await db.query('INSERT INTO task_entity VALUES (?,?,NULL,?)', [taskId, 'completed', JSON.stringify({ curation: authority })]);
      await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [traceId, taskId]);
      const calls = db.getRepository(ExecutionModelCallEntity);
      for (let index = 0; index < 102; index++)
        await calls.save({ executionId: traceId, idempotencyKey: String(index), preparedAt: new Date(), status: 'completed', usage: { private: index } });
      const activeTaskId = randomUUID();
      const activeTraceId = randomUUID();
      await db.query('INSERT INTO task_entity VALUES (?,?,?,?)', [activeTaskId, 'running', 'runner', JSON.stringify({ curation: authority })]);
      await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [activeTraceId, activeTaskId]);
      const active = await calls.save({
        executionId: activeTraceId,
        idempotencyKey: 'active',
        preparedAt: new Date(),
        status: 'completed',
        usage: { preserve: true },
      });
      const foreignTaskId = randomUUID();
      const foreignTraceId = randomUUID();
      await db.query('INSERT INTO task_entity VALUES (?,?,NULL,?)', [
        foreignTaskId,
        'completed',
        JSON.stringify({ curation: { ...authority, principalId: randomUUID() } }),
      ]);
      await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [foreignTraceId, foreignTaskId]);
      const foreign = await calls.save({
        executionId: foreignTraceId,
        idempotencyKey: 'foreign',
        preparedAt: new Date(),
        status: 'completed',
        usage: { preserve: true },
      });
      await expect(purgeHistoryTaskModelCalls(db.manager, operationId, principalId)).rejects.toThrow('transaction');
      expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, randomUUID()))).toEqual({ purged: 0, hasMore: false });
      await expect(
        db.transaction(async (manager) => {
          await purgeHistoryTaskModelCalls(manager, operationId, principalId);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect((await calls.find()).filter((call) => call.usage)).toHaveLength(104);
      expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, principalId))).toEqual({ purged: 100, hasMore: true });
      expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, principalId))).toEqual({ purged: 2, hasMore: false });
      expect(await db.transaction((manager) => purgeHistoryTaskModelCalls(manager, operationId, principalId))).toEqual({ purged: 0, hasMore: false });
      expect((await calls.findOneByOrFail({ id: active.id })).usage).toEqual({ preserve: true });
      expect((await calls.findOneByOrFail({ id: foreign.id })).usage).toEqual({ preserve: true });
      expect(await calls.count()).toBe(104);
    } finally {
      await dbHarness.close();
    }
  });
});

describe('history-task-checkpoint-purge', () => {
  it('invalidates only revoked terminal task checkpoints and removes their active pointers atomically', async () => {
    const dbHarness = await createLilkaDbHarness({
      entities: [
        ContextCheckpointEntity,
        ContextCheckpointPointerEntity,
        ContextSnapshotEntity,
        ContextSnapshotBodyEntity,
        HistoryDeletionEntity,
        ResponsePartBatchEntity,
        TraceEventEntity,
        ExecutionModelCallEntity,
      ],
    });
    const db = dbHarness.dataSource;
    try {
      await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
      await db.query(
        'CREATE TABLE task_entity (id TEXT, status TEXT, executionRunnerId TEXT, triggerExecution TEXT, input TEXT, output TEXT, attachments TEXT, context TEXT, agentFinalReport TEXT, stepExecutions TEXT, terminalOutcome TEXT)',
      );
      await db.query('CREATE TABLE execution_trace_entity (id TEXT, taskId TEXT)');
      await db.query(`CREATE TABLE message_entity (id TEXT, taskId TEXT, content TEXT, input TEXT, output TEXT,
        streamParts TEXT, providerMetadata TEXT, providerOptions TEXT, usage TEXT, finishReason TEXT,
        contextExcluded INTEGER, contextExclusionReason TEXT, contextExcludedAt TEXT)`);
      const principalId = randomUUID();
      const operationId = randomUUID();
      const batchId = randomUUID();
      const taskId = randomUUID();
      const traceId = randomUUID();
      const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
      await db
        .getRepository(HistoryDeletionEntity)
        .save({ id: operationId, principalId, requestKey: 'fixture', batchIds: [batchId], sourceIds: [], chronicleIds: [], providerOperations: [] });
      await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
      await db.query('INSERT INTO task_entity (id, status, executionRunnerId, triggerExecution, input) VALUES (?,?,?,?,?)', [
        taskId,
        'completed',
        null,
        JSON.stringify({ curation: authority }),
        'private task input',
      ]);
      await db.query('INSERT INTO execution_trace_entity VALUES (?,?)', [traceId, taskId]);
      const modelCall = await db.getRepository(ExecutionModelCallEntity).save({
        executionId: traceId,
        idempotencyKey: 'private-model-usage',
        preparedAt: new Date(),
        status: 'completed',
        usage: { arbitrary: 'PRIVATE_MODEL_METADATA' },
      });
      const checkpoints = db.getRepository(ContextCheckpointEntity);
      const pointers = db.getRepository(ContextCheckpointPointerEntity);
      const base = {
        ownerType: 'execution' as const,
        ownerId: traceId,
        version: 1,
        idempotencyKey: 'fixture',
        status: 'completed' as const,
        reason: 'private reason',
        summary: 'private summary',
        modelMetadata: { private: 'metadata' },
        contextSnapshotId: randomUUID(),
      };
      const checkpoint = await checkpoints.save(base);
      const foreign = await checkpoints.save({ ...base, id: randomUUID(), ownerId: randomUUID(), contextSnapshotId: randomUUID() });
      const digest = 'b'.repeat(64);
      await db.getRepository(ContextSnapshotBodyEntity).save({ digest, content: 'private snapshot body', byteLength: 21 });
      await db
        .getRepository(ContextSnapshotEntity)
        .save({ id: checkpoint.contextSnapshotId!, taskId, traceId, context: null, bodyDigest: digest, byteLength: 21 } as any);
      const purgeSnapshots = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId));
      expect((await purgeSnapshots()).purged).toBe(0);
      await pointers.save({ ownerKey: `execution:${traceId}`, ownerType: 'execution', ownerId: traceId, activeCheckpointId: checkpoint.id, activeVersion: 1 });
      const purge = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskCheckpoints(manager, operationId, principalId));
      await expect(purgeHistoryTaskCheckpoints(db.manager, operationId, principalId)).rejects.toThrow('transaction');
      await db.query("UPDATE task_entity SET executionRunnerId = 'active'");
      expect((await purge()).purged).toBe(0);
      await db.query('UPDATE task_entity SET executionRunnerId = NULL');
      await expect(
        runSerializedTransaction(db, async (manager) => {
          await purgeHistoryTaskCheckpoints(manager, operationId, principalId);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect((await checkpoints.findOneByOrFail({ id: checkpoint.id })).summary).toBe('private summary');
      expect(await pointers.count()).toBe(1);
      expect((await purge()).purged).toBe(1);
      const cleared = await checkpoints.findOneByOrFail({ id: checkpoint.id });
      expect(cleared.summary).toBeNull();
      expect(cleared.modelMetadata).toBeNull();
      expect(cleared.contextSnapshotId).toBeNull();
      expect(cleared.status).toBe('failed');
      expect(await pointers.count()).toBe(0);
      expect((await checkpoints.findOneByOrFail({ id: foreign.id })).summary).toBe('private summary');
      expect((await purge()).purged).toBe(0);
      expect((await purgeSnapshots()).purged).toBe(1);
      expect(await db.getRepository(ContextSnapshotBodyEntity).count()).toBe(0);
      expect((await purgeSnapshots()).purged).toBe(0);
      for (let version = 2; version <= 102; version++) {
        await checkpoints.save({ ...base, id: randomUUID(), version, idempotencyKey: `page-${version}`, contextSnapshotId: null });
      }
      const firstPage = await purge();
      expect(firstPage.purged).toBe(100);
      expect(firstPage.hasMoreCheckpoints).toBe(true);
      const lastPage = await purge();
      expect(lastPage.purged).toBe(1);
      expect(lastPage.hasMoreCheckpoints).toBe(false);
      await checkpoints.save({ ...base, id: randomUUID(), version: 103, idempotencyKey: 'durable-stage', contextSnapshotId: null });
      const service = new HistoryDeletionService(db, { principal: async () => principalId } as any, {} as any);
      await db.query('INSERT INTO message_entity (id, taskId, content) VALUES (?,?,?)', [randomUUID(), taskId, JSON.stringify('private durable message')]);
      await db.getRepository(HistoryDeletionEntity).update(operationId, {
        executionCleanup: {
          version: 1,
          state: 'snapshots-processed',
          afterTaskId: randomUUID(),
          checkpointsPurged: 5,
          snapshotsPurged: 2,
        },
      });
      let principalReads = 0;
      const otherAccount = new HistoryDeletionService(db, { principal: async () => '00000000-0000-4000-8000-000000000099' } as any, {} as any);
      await expect(otherAccount.advanceExecutionCleanup(operationId)).rejects.toThrow();
      const changedAccount = new HistoryDeletionService(db, { principal: async () => (++principalReads === 1 ? principalId : randomUUID()) } as any, {} as any);
      await expect(changedAccount.advanceExecutionCleanup(operationId)).rejects.toThrow('account changed');
      expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [taskId]))[0].input).toBe('private task input');
      expect((await db.query('SELECT content FROM message_entity WHERE taskId = ?', [taskId]))[0].content).toContain('private durable message');
      expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: operationId })).executionCleanup?.version).toBe(1);
      expect((await checkpoints.findOneByOrFail({ ownerId: traceId, version: 103 })).summary).toBe('private summary');
      const advanced = await service.advanceExecutionCleanup(operationId);
      expect(advanced.executionCleanup?.checkpointsPurged).toBe(6);
      expect(advanced.executionCleanup?.messagesPurged).toBe(1);
      expect(advanced.executionCleanup?.state).toBe('tasks-processed');
      expect(advanced.executionCleanup?.tasksPurged).toBe(1);
      expect(advanced.executionCleanup?.modelCallsPurged).toBe(1);
      expect((await db.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: modelCall.id })).usage).toBeNull();
      expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [taskId]))[0].input).toBe('');
      const restarted = new HistoryDeletionService(db, { principal: async () => principalId } as any, {} as any);
      expect((await restarted.advanceExecutionCleanup(operationId)).executionCleanup).toEqual(advanced.executionCleanup);
      expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: operationId })).state).toBe('pending');
      const responses = db.getRepository(ResponsePartBatchEntity);
      const response = await responses.save({
        executionId: traceId,
        modelCallId: randomUUID(),
        partIndexStart: 0,
        partIndexEnd: 0,
        partCount: 1,
        byteLength: 20,
        digest: 'original-digest',
        firstOccurredAt: new Date(),
        lastOccurredAt: new Date(),
        body: 'private response',
      });
      const unrelated = await responses.save({ ...response, id: randomUUID(), executionId: randomUUID(), modelCallId: randomUUID() });
      const cleanResponses = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskResponses(manager, operationId, principalId));
      expect((await cleanResponses()).purged).toBe(1);
      const removed = await responses.findOneByOrFail({ id: response.id });
      expect(removed.body).toBeNull();
      expect(removed.purged).toBe(true);
      expect(removed.digest).toBe('original-digest');
      expect((await responses.findOneByOrFail({ id: unrelated.id })).body).toBe('private response');
      expect((await cleanResponses()).purged).toBe(0);
      await responses.save({ ...response, id: randomUUID(), modelCallId: randomUUID(), body: 'worker response' });
      await db.getRepository(HistoryDeletionEntity).update(operationId, {
        executionCleanup: {
          version: 2,
          state: 'messages-processed',
          afterTaskId: randomUUID(),
          checkpointsPurged: 6,
          snapshotsPurged: 2,
          messagesPurged: 1,
        },
      });
      expect((await restarted.advanceExecutionCleanup(operationId)).executionCleanup?.responsesPurged).toBe(1);
      const events = db.getRepository(TraceEventEntity);
      const event = await events.save({
        traceId,
        sequence: 1,
        type: 'tool.result',
        occurredAt: new Date(),
        payload: { text: 'private event' },
        redactionMetadata: { text: 'private diagnostic' },
      });
      const foreignEvent = await events.save({ ...event, id: randomUUID(), traceId: randomUUID() });
      const cleanEvents = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskEvents(manager, operationId, principalId));
      expect((await cleanEvents()).purged).toBe(1);
      const clearedEvent = await events.findOneByOrFail({ id: event.id });
      expect(clearedEvent.payload).toEqual({ purged: true, reason: 'history-source-deletion' });
      expect(clearedEvent.redactionMetadata).toBeNull();
      expect(clearedEvent.sequence).toBe(1);
      expect((await events.findOneByOrFail({ id: foreignEvent.id })).payload).toEqual({ text: 'private event' });
      expect((await cleanEvents()).purged).toBe(0);
      await events.save({ ...event, id: randomUUID(), sequence: 2, payload: { private: 'worker event' } });
      await db.getRepository(HistoryDeletionEntity).update(operationId, {
        executionCleanup: {
          version: 3,
          state: 'responses-processed',
          afterTaskId: randomUUID(),
          checkpointsPurged: 6,
          snapshotsPurged: 2,
          messagesPurged: 1,
          responsesPurged: 1,
        },
      });
      expect((await restarted.advanceExecutionCleanup(operationId)).executionCleanup?.eventsPurged).toBe(1);
      for (let index = 0; index < 101; index++) {
        await db.query('INSERT INTO message_entity (id, taskId, content) VALUES (?,?,?)', [randomUUID(), taskId, JSON.stringify('bounded private message')]);
      }
      const deletionRepo = db.getRepository(HistoryDeletionEntity);
      const prior = (await deletionRepo.findOneByOrFail({ id: operationId })).executionCleanup!;
      await deletionRepo.update(operationId, { executionCleanup: { ...prior, state: 'pending', afterTaskId: '' } });
      const first = (await restarted.advanceExecutionCleanup(operationId)).executionCleanup!;
      expect(first.state).toBe('pending');
      expect(first.afterTaskId).toBe('');
      expect(first.messagesPurged).toBe((prior.messagesPurged ?? 0) + 100);
      const freshService = new HistoryDeletionService(db, { principal: async () => principalId } as any, {} as any);
      const final = (await freshService.advanceExecutionCleanup(operationId)).executionCleanup!;
      expect(final.state).toBe('tasks-processed');
      expect(final.messagesPurged).toBe((prior.messagesPurged ?? 0) + 101);
      expect((await freshService.advanceExecutionCleanup(operationId)).executionCleanup).toEqual(final);
      const pageIds: string[] = [];
      for (let index = 1; index <= 101; index++) {
        const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
        pageIds.push(id);
        await db.query('INSERT INTO task_entity (id, status, executionRunnerId, triggerExecution, input) VALUES (?,?,?,?,?)', [
          id,
          index === 1 ? 'running' : 'completed',
          index === 1 ? 'active' : null,
          JSON.stringify({ curation: authority }),
          'page private input',
        ]);
      }
      await deletionRepo.update(operationId, { executionCleanup: { ...final, state: 'pending', afterTaskId: '' } });
      const waitingPage = (await freshService.advanceExecutionCleanup(operationId)).executionCleanup!;
      expect(waitingPage.state).toBe('pending');
      expect(waitingPage.afterTaskId).not.toBe('');
      const laterPage = (await freshService.advanceExecutionCleanup(operationId)).executionCleanup!;
      expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [pageIds[100]]))[0].input).toBe('');
      expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [pageIds[0]]))[0].input).toBe('page private input');
      expect(laterPage.state).toBe('waiting');
      expect(laterPage.afterTaskId).toBe('');
      await db.query("UPDATE task_entity SET status = 'completed', executionRunnerId = NULL WHERE id = ?", [pageIds[0]]);
      await freshService.advanceExecutionCleanup(operationId);
      expect((await freshService.advanceExecutionCleanup(operationId)).executionCleanup?.state).toBe('tasks-processed');
    } finally {
      await dbHarness.close();
    }
  });
});

describe('history-private-task-inventory', () => {
  it('inventories only matching immutable curation scopes and defers active runners', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await db.query('CREATE TABLE history_deletion_entity (id TEXT, principalId TEXT, batchIds TEXT)');
      await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
      await db.query('CREATE TABLE task_entity (id TEXT, status TEXT, executionRunnerId TEXT, triggerExecution TEXT)');
      const principalId = randomUUID();
      const operationId = randomUUID();
      const batchId = randomUUID();
      const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
      await db.query('INSERT INTO history_deletion_entity VALUES (?,?,?)', [operationId, principalId, JSON.stringify([batchId])]);
      await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
      const add = async (status: string, runner: string | null, curation: unknown) => {
        const id = randomUUID();
        await db.query('INSERT INTO task_entity (id, status, executionRunnerId, triggerExecution) VALUES (?,?,?,?)', [
          id,
          status,
          runner,
          JSON.stringify({ curation }),
        ]);
        return id;
      };
      const terminal = await add('completed', null, authority);
      const active = await add('running', 'runner', authority);
      const finishing = await add('completed', 'runner', authority);
      await add('completed', null, { ...authority, principalId: randomUUID() });
      await add('completed', null, { ...authority, target: { type: 'project', id: principalId } });
      await add('completed', null, { ...authority, target: { type: 'user', id: randomUUID() } });
      await add('completed', null, null);
      const result = await historyPrivateTaskInventory(db.manager, operationId, principalId);
      expect(result.tasks).toHaveLength(3);
      expect(result.tasks.find((task) => task.id === terminal)?.disposition).toBe('terminal-candidate');
      expect(result.tasks.find((task) => task.id === active)?.disposition).toBe('wait-for-stop');
      expect(result.tasks.find((task) => task.id === finishing)?.disposition).toBe('wait-for-stop');
      expect((await historyPrivateTaskInventory(db.manager, operationId, randomUUID())).tasks).toEqual([]);
      expect(result.nextAfterId).toBeNull();
      await db.query('CREATE TABLE context_snapshot_entity (id TEXT, taskId TEXT, context TEXT, bodyDigest TEXT, byteLength INTEGER)');
      await db.query('CREATE TABLE context_snapshot_body_entity (digest TEXT, content TEXT)');
      await db.query('CREATE TABLE context_checkpoint_entity (contextSnapshotId TEXT)');
      const digest = 'a'.repeat(64);
      await db.query('INSERT INTO context_snapshot_body_entity VALUES (?,?)', [digest, 'shared synthetic payload']);
      for (const [id, task] of [
        ['purge', terminal],
        ['checkpoint', terminal],
        ['active', active],
        ['foreign', randomUUID()],
      ]) {
        await db.query('INSERT INTO context_snapshot_entity VALUES (?,?,?,?,?)', [id, task, null, digest, 24]);
      }
      await db.query('INSERT INTO context_checkpoint_entity VALUES (?)', ['checkpoint']);
      await db.query("UPDATE curation_batch_entity SET state = 'completed'");
      expect((await historyPrivateTaskInventory(db.manager, operationId, principalId)).tasks.every((task) => task.disposition === 'wait-for-revocation')).toBe(
        true,
      );
      expect((await runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId))).purged).toBe(0);
      await db.query(`CREATE TABLE message_entity (id TEXT, taskId TEXT, content TEXT, input TEXT, output TEXT,
        streamParts TEXT, providerMetadata TEXT, providerOptions TEXT, usage TEXT, finishReason TEXT,
        contextExcluded INTEGER, contextExclusionReason TEXT, contextExcludedAt TEXT)`);
      for (const [id, task] of [
        ['owned-message', terminal],
        ['active-message', active],
        ['foreign-message', randomUUID()],
      ]) {
        await db.query('INSERT INTO message_entity (id, taskId, content, input, streamParts) VALUES (?,?,?,?,?)', [
          id,
          task,
          JSON.stringify('private synthetic text'),
          'private prompt',
          '[{"text":"private stream"}]',
        ]);
      }
      const purgeMessages = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskMessages(manager, operationId, principalId));
      await db.query("UPDATE curation_batch_entity SET state = 'cancelled'");
      expect((await purgeMessages()).purged).toBe(1);
      const [clearedMessage] = await db.query("SELECT * FROM message_entity WHERE id = 'owned-message'");
      expect(JSON.parse(clearedMessage.content)).toBe('');
      expect(clearedMessage.input).toBeNull();
      expect(clearedMessage.streamParts).toBeNull();
      expect(clearedMessage.contextExcluded).toBe(1);
      expect((await db.query("SELECT content FROM message_entity WHERE id = 'foreign-message'"))[0].content).toContain('private synthetic');
      expect((await db.query("SELECT content FROM message_entity WHERE id = 'active-message'"))[0].content).toContain('private synthetic');
      expect((await purgeMessages()).purged).toBe(0);
      for (const column of ['input', 'output', 'attachments', 'context', 'agentFinalReport', 'stepExecutions', 'terminalOutcome']) {
        await db.query(`ALTER TABLE task_entity ADD COLUMN ${column} TEXT`);
      }
      await db.query('UPDATE task_entity SET input = ?, output = ?', ['private prompt', 'private output']);
      const cleanTasks = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskPayloads(manager, operationId, principalId));
      expect((await cleanTasks()).purged).toBe(1);
      const [cleanedTask] = await db.query('SELECT * FROM task_entity WHERE id = ?', [terminal]);
      expect(cleanedTask.input).toBe('');
      expect(cleanedTask.output).toBeNull();
      expect(JSON.parse(cleanedTask.triggerExecution).curation).toEqual(authority);
      expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [active]))[0].input).toBe('private prompt');
      expect((await cleanTasks()).purged).toBe(0);
      await db.query("UPDATE curation_batch_entity SET state = 'cancelled'");
      const purge = await runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId));
      expect(purge.purged).toBe(1);
      expect(purge.remainingSnapshots).toBe(1);
      expect(purge.waitingTasks).toBe(2);
      const [cleared] = await db.query('SELECT * FROM context_snapshot_entity WHERE id = ?', ['purge']);
      expect(cleared.bodyDigest).toBeNull();
      expect(JSON.parse(cleared.context).purged).toBe(true);
      expect((await db.query('SELECT * FROM context_snapshot_body_entity')).length).toBe(1);
      expect((await runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId))).purged).toBe(0);
      for (let index = 0; index < 101; index++) await add('failed', null, authority);
      const first = await historyPrivateTaskInventory(db.manager, operationId, principalId);
      const second = await historyPrivateTaskInventory(db.manager, operationId, principalId, first.nextAfterId!);
      expect(first.tasks).toHaveLength(100);
      expect(second.tasks).toHaveLength(4);
      expect(new Set([...first.tasks, ...second.tasks].map((task) => task.id)).size).toBe(104);
      expect(second.nextAfterId).toBeNull();
    } finally {
      await db.destroy();
    }
  });
});

describe('history-operational-sql-intent', () => {
  it('persists uncertain SQL publication across restart and rejects conflicting retries or ownership', async () => {
    const workspace = createTempWorkspace('lilka-sql-intent-');
    const open = () =>
      new DataSource({ type: 'sqlite', database: workspace.path('fixture.sqlite'), entities: [HistoryDeletionEntity], synchronize: true }).initialize();
    let db = await open();
    try {
      const principalId = crypto.randomUUID();
      const writeId = crypto.randomUUID();
      const deletion = await db.getRepository(HistoryDeletionEntity).save({
        principalId,
        requestKey: 'fixture',
        sourceIds: [],
        chronicleIds: [],
        batchIds: [],
        state: 'provider-pending',
        providerOperations: [
          {
            writeId,
            backend: MemoryBackendKind.OPERATIONAL,
            scopeType: 'user',
            scopeId: principalId,
            removedSourceIds: [],
            retainedSourceIds: [],
            action: 'reassess',
            state: 'reassessed',
            residuals: 'present',
          },
        ],
      });
      const target = { deletionId: deletion.id, principalId, writeId, scopeType: 'user' as const, scopeId: principalId };
      const intent = { beforeHash: 'a'.repeat(64), afterHash: 'b'.repeat(64), removedPageIds: ['c'.repeat(32)] };
      await Promise.all([reserveOperationalSqlCleanup(db, target, intent), reserveOperationalSqlCleanup(db, target, intent)]);
      const saved = (await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup!;
      expect(saved.state).toBe('unknown');
      await db.destroy();
      db = await open();
      await reserveOperationalSqlCleanup(db, target, intent);
      expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(saved);
      expect(await reconcileOperationalSqlCleanup(db, target, intent.beforeHash)).toBe('retry');
      expect(await reconcileOperationalSqlCleanup(db, target, 'e'.repeat(64))).toBe('conflict');
      expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(saved);
      await expect(reconcileOperationalSqlCleanup(db, { ...target, scopeId: crypto.randomUUID() }, intent.afterHash)).rejects.toThrow('eligible');
      expect(await reconcileOperationalSqlCleanup(db, target, intent.afterHash)).toBe('processed');
      const processed = (await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup!;
      expect(processed.processedAt).toBeTruthy();
      await db.destroy();
      db = await open();
      expect(await reconcileOperationalSqlCleanup(db, target, intent.afterHash)).toBe('processed');
      expect(await reconcileOperationalSqlCleanup(db, target, intent.beforeHash)).toBe('conflict');
      expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(processed);
      await expect(reserveOperationalSqlCleanup(db, target, { ...intent, afterHash: 'd'.repeat(64) })).rejects.toThrow('reconciliation');
      await expect(reserveOperationalSqlCleanup(db, { ...target, principalId: crypto.randomUUID() }, intent)).rejects.toThrow();
      await expect(reserveOperationalSqlCleanup(db, { ...target, scopeId: crypto.randomUUID() }, intent)).rejects.toThrow('eligible');
      await expect(reserveOperationalSqlCleanup(db, target, { ...intent, removedPageIds: [] })).rejects.toThrow('Invalid');
      expect((await db.getRepository(HistoryDeletionEntity).findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toEqual(processed);
    } finally {
      if (db.isInitialized) await db.destroy();
      workspace.cleanup();
    }
  });
});

describe('history-operational-version-forgetting', () => {
  for (const scenario of ['commit', 'rollback', 'foreign-keys-off'] as const) {
    it(`selective version cleanup uses real SQLite transaction: ${scenario}`, async () => {
      const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
      const runner = db.createQueryRunner();
      const target = { pageId: 'a'.repeat(32), workspaceId: 'b'.repeat(32), projectId: 'c'.repeat(32), path: 'fact.md', expectedBody: 'old synthetic fact' };
      const page = Buffer.from(target.pageId, 'hex');
      const workspace = Buffer.from(target.workspaceId, 'hex');
      const project = Buffer.from(target.projectId, 'hex');
      try {
        await runner.query('CREATE TABLE pages(id BLOB PRIMARY KEY,workspace_id BLOB,project_id BLOB,path TEXT,body TEXT,is_latest INTEGER)');
        await runner.query('CREATE TABLE audit_log(id INTEGER PRIMARY KEY,page_id BLOB,workspace_id BLOB,project_id BLOB)');
        await runner.query('CREATE TABLE auto_improve_proposals(id BLOB,applied_page_id BLOB,target_latest_page_id_at_stage BLOB)');
        await runner.query('CREATE TABLE page_embeddings(page_id BLOB REFERENCES pages(id) ON DELETE CASCADE,vector BLOB)');
        if (scenario !== 'rollback') await runner.query('CREATE VIRTUAL TABLE pages_fts USING fts5(body)');
        await runner.query('INSERT INTO pages VALUES(?,?,?,?,?,0)', [page, workspace, project, target.path, target.expectedBody]);
        await runner.query('INSERT INTO pages VALUES(?,?,?,?,?,1)', [
          Buffer.from('d'.repeat(32), 'hex'),
          workspace,
          project,
          target.path,
          'current independent fact',
        ]);
        await runner.query('INSERT INTO audit_log VALUES(1,?,?,?)', [page, workspace, project]);
        await runner.query('INSERT INTO page_embeddings VALUES(?,?)', [page, Buffer.from([1, 2, 3])]);
        if (scenario === 'foreign-keys-off') await runner.query('PRAGMA foreign_keys=OFF');
        await runner.startTransaction();
        if (scenario === 'commit') {
          await forgetOperationalHistoricalVersion(runner, target);
          await runner.commitTransaction();
          expect(await runner.query('SELECT body FROM pages')).toEqual([{ body: 'current independent fact' }]);
          expect(await runner.query('SELECT * FROM page_embeddings')).toHaveLength(0);
          expect(await runner.query('SELECT * FROM audit_log')).toHaveLength(0);
        } else {
          await expect(forgetOperationalHistoricalVersion(runner, target)).rejects.toThrow(scenario === 'rollback' ? 'pages_fts' : 'foreign key');
          // Internal savepoint restores changes before the caller rolls back.
          expect(await runner.query('SELECT * FROM pages')).toHaveLength(2);
          expect(await runner.query('SELECT * FROM audit_log')).toHaveLength(1);
          expect(await runner.query('SELECT * FROM page_embeddings')).toHaveLength(1);
          await runner.rollbackTransaction();
          expect(await runner.query('SELECT * FROM pages')).toHaveLength(2);
          expect(await runner.query('SELECT * FROM page_embeddings')).toHaveLength(1);
          expect(await runner.query('SELECT * FROM audit_log')).toHaveLength(1);
        }
        expect(await runner.query('PRAGMA foreign_key_check')).toHaveLength(0);
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
        await db.destroy();
      }
    });
  }
});

describe('history-sql-cleanup-authorization', () => {
  for (const scenario of ['account', 'project-folder', 'revoked'] as const) {
    it(`SQL cleanup rejects ${scenario} change before publication`, async () => {
      const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
      try {
        const db = harness.dataSource;
        const principalId = harness.getPrincipal();
        const scopeId = crypto.randomUUID();
        const repo = db.getRepository(HistoryDeletionEntity);
        const write = await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: crypto.randomUUID(),
          triggerExecutionId: crypto.randomUUID(),
          backend: MemoryBackendKind.OPERATIONAL,
          scopeType: MemoryStoreScopeType.PROJECT,
          scopeId,
          operation: 'memory_write_page',
          requestHash: crypto.randomUUID(),
          request: { path: 'fact.md', body: 'obsolete synthetic fact' },
          sourceIds: [],
          status: 'completed',
        });
        const deletion = await repo.save({
          principalId,
          requestKey: crypto.randomUUID(),
          sourceIds: [],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: write.id,
              backend: write.backend,
              scopeType: write.scopeType,
              scopeId,
              removedSourceIds: [],
              retainedSourceIds: [],
              action: 'reassess',
              state: 'reassessed',
              residuals: 'present',
            },
          ],
        });
        let changed = false;
        let published = false;
        const sharedProject = { id: scopeId, localFolderPath: '/synthetic/authorized' };
        const service = new HistoryProviderDeletionService(
          db,
          {
            status: async (id: string) => {
              if (changed && scenario === 'account') throw new Error('account changed');
              return repo.findOneByOrFail({ id, principalId });
            },
          } as any,
          {
            assertProject: async () => {
              if (changed && scenario === 'revoked') throw new Error('permission revoked');
              if (changed && scenario === 'project-folder') sharedProject.localFolderPath = '/synthetic/other';
              return sharedProject;
            },
          } as any,
          {
            forgetOperationalHistoricalSql: async (_input: unknown, _record: unknown, authorize: () => Promise<void>) => {
              changed = true;
              await authorize();
              published = true;
              return { published: false, removedPageIds: [] };
            },
          } as any,
        );
        await expect(service.cleanupOperationalSql(deletion.id)).rejects.toThrow();
        expect(published).toBe(false);
        expect((await repo.findOneByOrFail({ id: deletion.id })).providerOperations[0].sqlCleanup).toBeUndefined();
        expect((await repo.findOneByOrFail({ id: deletion.id })).errorCode).toBe('SQL_CLEANUP_PENDING');
      } finally {
        await harness.close();
      }
    });
  }
});

describe('history-sql-cleanup-noop', () => {
  for (const scenario of ['changed-store', 'missing-audit', 'changed-audit-scope', 'missing-audit-payload'] as const) {
    it(`preserves uncertain SQL publication: ${scenario}`, async () => {
      const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
      try {
        const db = harness.dataSource;
        const principalId = harness.getPrincipal();
        const write = await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: crypto.randomUUID(),
          triggerExecutionId: crypto.randomUUID(),
          backend: MemoryBackendKind.OPERATIONAL,
          scopeType: MemoryStoreScopeType.USER,
          scopeId: principalId,
          operation: 'memory_write_page',
          requestHash: crypto.randomUUID(),
          request: { path: 'fact.md', body: 'Synthetic' },
          sourceIds: [],
          status: 'completed',
        });
        const repo = db.getRepository(HistoryDeletionEntity);
        const intent = {
          version: 1 as const,
          state: 'unknown' as const,
          beforeHash: 'a'.repeat(64),
          afterHash: 'b'.repeat(64),
          removedPageIds: ['c'.repeat(32)],
          reservedAt: new Date().toISOString(),
        };
        const deletion = await repo.save({
          principalId,
          requestKey: crypto.randomUUID(),
          sourceIds: [],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          errorCode: 'SQL_CLEANUP_PENDING',
          providerOperations: [
            {
              writeId: write.id,
              backend: write.backend,
              scopeType: write.scopeType,
              scopeId: principalId,
              removedSourceIds: [],
              retainedSourceIds: [],
              action: 'reassess',
              state: 'reassessed',
              residuals: 'present',
              sqlCleanup: intent,
            },
          ],
        });
        const independent = await db
          .getRepository(MemoryCurationWriteEntity)
          .save({ ...write, id: undefined, requestHash: crypto.randomUUID(), request: { path: 'independent.md', body: 'Independent synthetic' } });
        const independentError = scenario === 'changed-store' ? 'PROVIDER_ABSENCE_NOT_PROVEN' : 'SQL_CLEANUP_PENDING';
        deletion.providerOperations.push({ ...deletion.providerOperations[0]!, writeId: independent.id, sqlCleanup: undefined, errorCode: independentError });
        await repo.save(deletion);
        let independentChecked = false;
        let reads = 0;
        if (scenario === 'missing-audit') await db.getRepository(MemoryCurationWriteEntity).delete(write.id);
        if (scenario === 'changed-audit-scope') await db.getRepository(MemoryCurationWriteEntity).update(write.id, { scopeId: crypto.randomUUID() });
        if (scenario === 'missing-audit-payload') await db.getRepository(MemoryCurationWriteEntity).update(write.id, { request: {} });
        const service = new HistoryProviderDeletionService(
          db,
          { status: (id: string) => repo.findOneByOrFail({ id, principalId }) } as any,
          {} as any,
          {
            reconcileOperationalHistoricalSql: async (_input: unknown, authorize: () => Promise<void>, reconcile: (hash: string) => Promise<unknown>) => {
              await authorize();
              return reconcile(++reads === 1 ? intent.beforeHash : 'd'.repeat(64));
            },
            forgetOperationalHistoricalSql: async (_input: unknown, record: { path: string }, authorize: () => Promise<void>) => {
              await authorize();
              if (record.path === 'independent.md') independentChecked = true;
              return { published: false, removedPageIds: [] };
            },
          } as any,
        );
        await expect(service.cleanupOperationalSql(deletion.id)).rejects.toThrow();
        expect(reads).toBe(scenario === 'changed-store' ? 2 : 0);
        const saved = await repo.findOneByOrFail({ id: deletion.id });
        expect(saved.errorCode).toBe('SQL_CLEANUP_PENDING');
        expect(saved.providerOperations[0].sqlCleanup).toEqual(intent);
        expect(saved.providerOperations[0].errorCode).toBe('SQL_CLEANUP_PENDING');
        expect(saved.providerOperations[1].errorCode).toBe(independentError === 'SQL_CLEANUP_PENDING' ? undefined : independentError);
        expect(independentChecked).toBe(true);
      } finally {
        await harness.close();
      }
    });
  }
});

describe('history-orphan-snapshot-bodies', () => {
  it('removes only selected unreferenced bodies and preserves shared or unrelated payloads', async () => {
    const dbHarness = await createLilkaDbHarness({
      entities: [ContextSnapshotEntity, ContextSnapshotBodyEntity],
    });
    const db = dbHarness.dataSource;
    try {
      const bodies = db.getRepository(ContextSnapshotBodyEntity);
      const snapshots = db.getRepository(ContextSnapshotEntity);
      const shared = 'a'.repeat(64);
      const orphan = 'b'.repeat(64);
      const unrelated = 'c'.repeat(64);
      await bodies.save([shared, orphan, unrelated].map((digest) => ({ digest, content: 'synthetic', byteLength: 9 })));
      const snapshot = await snapshots.save({ traceId: 'independent-execution', bodyDigest: shared, context: null });
      await expect(removeUnreferencedHistorySnapshotBodies(db.manager, [orphan])).rejects.toThrow('transaction');
      await runSerializedTransaction(db, (manager) => removeUnreferencedHistorySnapshotBodies(manager, [shared, orphan, orphan]));
      expect(await bodies.count()).toBe(2);
      expect(await bodies.findOneBy({ digest: shared })).not.toBeNull();
      expect(await bodies.findOneBy({ digest: unrelated })).not.toBeNull();
      await expect(
        runSerializedTransaction(db, async (manager) => {
          await manager.getRepository(ContextSnapshotEntity).delete(snapshot.id);
          await removeUnreferencedHistorySnapshotBodies(manager, [shared]);
          throw new Error('fixture interruption before commit');
        }),
      ).rejects.toThrow('interruption before commit');
      expect((await snapshots.findOneByOrFail({ id: snapshot.id })).bodyDigest).toBe(shared);
      expect((await bodies.findOneByOrFail({ digest: shared })).content).toBe('synthetic');
      await runSerializedTransaction(db, async (manager) => {
        await manager.getRepository(ContextSnapshotEntity).delete(snapshot.id);
        await removeUnreferencedHistorySnapshotBodies(manager, [shared]);
      });
      expect(await bodies.count()).toBe(1);
      expect(await bodies.findOneBy({ digest: unrelated })).not.toBeNull();
    } finally {
      await dbHarness.close();
    }
  });
});

describe('history-unknown-store-write', () => {
  it('persists unknown-store blocking across tasks without blocking other providers or owners', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const writes = db.getRepository(MemoryCurationWriteEntity);
      const owner = harness.getPrincipal();
      let targetOwner = owner;
      let batchId = randomUUID();
      const tasks = {
        findOne: async ({ where }: any) => ({
          id: where.id,
          triggerExecution: {
            id: randomUUID(),
            curation: { principalId: targetOwner, batchId, target: { type: 'user', id: targetOwner } },
          },
        }),
      } as any;
      let service = new MemoryCurationAuditService(writes, tasks);
      const input = {
        taskId: randomUUID(),
        backend: MemoryBackendKind.INVESTIGATIVE,
        scopeType: MemoryStoreScopeType.USER,
        operation: 'mempalace_add_drawer',
        args: { wing: 'personal', room: 'backup', content: 'Synthetic evidence' },
        sourceIds: [randomUUID()],
      };
      await expect(
        service.execute({
          ...input,
          write: async () => {
            throw new Error('Synthetic uncertain transport');
          },
        }),
      ).rejects.toThrow('Synthetic uncertain transport');
      const unresolved = await writes.findOneByOrFail({ scopeId: owner });
      expect(unresolved.status).toBe('unknown');
      // Fresh service and another task/batch must still observe the persisted gate.
      service = new MemoryCurationAuditService(writes, tasks);
      batchId = randomUUID();
      let mutations = 0;
      const write = async () => {
        mutations++;
        return { success: true };
      };
      await expect(service.execute({ ...input, taskId: randomUUID(), args: { ...input.args, source_file: 'changed' }, write })).rejects.toThrow(
        'store requires provider reconciliation',
      );
      expect(mutations).toBe(0);
      expect(await writes.count()).toBe(1);
      await service.execute({
        ...input,
        taskId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        operation: 'memory_write_page',
        args: { path: 'notes/synthetic.md', body: 'Synthetic' },
        write,
      });
      expect(mutations).toBe(1);
      targetOwner = randomUUID();
      await service.execute({ ...input, taskId: randomUUID(), write });
      expect(mutations).toBe(2);
      expect((await writes.findOneByOrFail({ id: unresolved.id })).status).toBe('unknown');
      expect(await writes.count()).toBe(3);
    } finally {
      await harness.close();
    }
  });
});
