import 'reflect-metadata';
import { describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { DataSource, IsNull } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';
import { HistoryProviderDeletionService } from '@/server/lilka/memories/domain/services/history-provider-deletion.service';
import { HistoryReassessmentApplicationService } from '@/server/lilka/memories/domain/services/history-reassessment-application.service';
import { HistoryRecoveryService } from '@/server/lilka/memories/domain/services/history-recovery.service';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { memoryRecordAbsent } from '@/server/lilka/memories/domain/services/memory-record-absence';
import { memoryRecordIdentity } from '@/server/lilka/memories/domain/services/memory-record-identity';
import { memoryResultObject } from '@/server/lilka/memories/domain/services/memory-result';
import { MemoryStoreLifecycleService } from '@/server/lilka/memories/domain/services/memory-store-lifecycle.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { provenanceRecordRead } from '@/server/lilka/memories/domain/services/provenance-record-read';
import { assertProvenanceSourceSnapshot } from '@/server/lilka/memories/domain/services/provenance-source-snapshot';
import { reassessmentProviderOperation, reassessmentProviderState } from '@/server/lilka/memories/domain/services/reassessment-provider-operation';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { createHistoryHarness } from '../../../../harnesses/history.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';

describe('history-write-provenance', () => {
  it('preserves retry identity and creates verified cross-batch contributions without another provider write', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const authority = { principalId, batchId: randomUUID(), target: { type: MemoryStoreScopeType.USER, id: principalId } };
      const tasks = { findOne: async ({ where }: any) => ({ id: where.id, triggerExecution: { id: randomUUID(), curation: authority } }) };
      const repo = db.getRepository(MemoryCurationWriteEntity);
      const audit = new MemoryCurationAuditService(repo, tasks as any);
      const write = mock(async () => ({ page: 'fact' }));
      const firstSource = randomUUID();
      const secondSource = randomUUID();
      const input = {
        taskId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        operation: 'memory_write_page',
        args: { path: 'fact', body: 'A fact' },
        sourceIds: [firstSource],
        write,
      };
      await audit.execute(input);
      await audit.execute({ ...input, taskId: randomUUID(), sourceIds: [secondSource] });
      await audit.execute({ ...input, taskId: randomUUID(), sourceIds: [firstSource, secondSource] });
      expect(write).toHaveBeenCalledTimes(1);
      const rows = await repo.find();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.sourceIds).toEqual([firstSource, secondSource].sort());
      expect(rows[0]?.status).toBe('completed');
      expect(rows[0]?.batchId).toBe(authority.batchId);
      authority.batchId = randomUUID();
      const thirdSource = randomUUID();
      const verifyExisting = mock(async (candidate: MemoryCurationWriteEntity) => {
        expect(candidate.id).toBe(rows[0]!.id);
        return { body: 'A fact' };
      });
      await audit.execute({ ...input, taskId: randomUUID(), sourceIds: [thirdSource], verifyExisting });
      expect(write).toHaveBeenCalledTimes(1);
      expect(verifyExisting).toHaveBeenCalledTimes(1);
      const contributions = await repo.find();
      expect(contributions).toHaveLength(2);
      const linked = contributions.find((row) => row.batchId === authority.batchId)!;
      expect(linked.sourceIds).toEqual([thirdSource]);
      expect(linked.status).toBe('completed');
      authority.batchId = randomUUID();
      await expect(
        audit.execute({
          ...input,
          taskId: randomUUID(),
          verifyExisting: async () => {
            throw new Error('Provider changed');
          },
        }),
      ).rejects.toThrow('Provider changed');
      expect(await repo.count()).toBe(2);
      expect(write).toHaveBeenCalledTimes(1);
      authority.batchId = randomUUID();
      await expect(
        audit.execute({
          ...input,
          taskId: randomUUID(),
          verifyExisting: async () => ({ body: 'A fact' }),
          validateReusePublication: async (manager) => {
            expect(manager.queryRunner?.isTransactionActive).toBe(true);
            throw new Error('Evidence changed before provenance publication');
          },
        }),
      ).rejects.toThrow('Evidence changed');
      expect(await repo.count()).toBe(2);
      authority.batchId = randomUUID();
      await expect(
        audit.execute({
          ...input,
          taskId: randomUUID(),
          verifyExisting: async (candidate) => {
            await repo.update(candidate.id, { supersededByBatchId: randomUUID() });
            return { body: 'A fact' };
          },
        }),
      ).rejects.toThrow('changed during provenance verification');
      expect(await repo.count()).toBe(2);
    } finally {
      await harness.close();
    }
  });
});

describe('history-provenance-deletion-race', () => {
  it('does not publish reused provenance after deletion revokes its new source during provider verification', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const owner = harness.getPrincipal();
      await db.getRepository(UserSettingsEntity).save({ id: owner });
      await harness.seedSetting({
        principalId: owner,
        scopeType: 'user',
        scopeId: owner,
        deviceId: randomUUID(),
        version: 1,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        enabledAfter: new Date(),
      });
      const sources = db.getRepository(HistorySourceEntity);
      const makeSource = () =>
        harness.seedSource({
          principalId: owner,
          deviceId: randomUUID(),
          sourceKey: randomUUID(),
          kind: 'conversation',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(),
          localDate: '2026-09-08',
          textPath: 'fixture.json',
          byteSize: 10,
          state: 'available',
        });
      const first = await makeSource();
      const second = await makeSource();
      const makeBatch = async (source: HistorySourceEntity) => {
        const id = randomUUID();
        const leaseToken = randomUUID();
        return db.getRepository(CurationBatchEntity).save({
          id,
          batchKey: id,
          purpose: 'memory',
          state: 'running',
          leaseToken,
          leaseUntil: new Date(Date.now() + 60000),
          authority: { principalId: owner, target: { type: MemoryStoreScopeType.USER, id: owner }, batchId: id, policyVersion: 1, leaseToken },
          sources: [{ id: source.id, hash: source.hash, kind: source.kind, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
        });
      };
      let batch = await makeBatch(first);
      const writes = db.getRepository(MemoryCurationWriteEntity);
      const audit = new MemoryCurationAuditService(writes, {
        findOne: async ({ where }: any) => ({ id: where.id, triggerExecution: { id: randomUUID(), curation: batch.authority } }),
      } as any);
      const mutate = mock(async () => ({ body: 'fact' }));
      const base = {
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        operation: 'memory_write_page',
        args: { path: 'notes/fact.md', body: 'fact' },
        write: mutate,
      };
      await audit.execute({ ...base, taskId: randomUUID(), sourceIds: [first.id] });
      batch = await makeBatch(second);
      const deletion = new HistoryDeletionService(db, { principal: async () => owner } as any, {} as any);
      await expect(
        audit.execute({
          ...base,
          taskId: randomUUID(),
          sourceIds: [second.id],
          verifyExisting: async () => {
            await deletion.request([second.id]);
            return { body: 'fact' };
          },
          validateReusePublication: (manager, authority) => assertProvenanceSourceSnapshot(manager, authority, [second.id]),
        }),
      ).rejects.toThrow('Curation changed');
      expect(await writes.count()).toBe(1);
      expect(mutate).toHaveBeenCalledTimes(1);
      expect((await sources.findOneByOrFail({ id: first.id })).state).toBe('available');
      expect((await sources.findOneByOrFail({ id: second.id })).state).not.toBe('available');
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe('cancelled');
      const third = await makeSource();
      batch = await makeBatch(third);
      await audit.execute({
        ...base,
        taskId: randomUUID(),
        sourceIds: [third.id],
        verifyExisting: async () => ({ body: 'fact' }),
        validateReusePublication: (manager, authority) => assertProvenanceSourceSnapshot(manager, authority, [third.id]),
      });
      expect(await writes.count()).toBe(2);
      expect(mutate).toHaveBeenCalledTimes(1);
      const afterPublication = await deletion.request([third.id]);
      expect(afterPublication.providerOperations).toHaveLength(1);
      expect(afterPublication.providerOperations[0]?.retainedSourceIds).toEqual([first.id]);
      expect(afterPublication.providerOperations[0]?.removedSourceIds).toEqual([third.id]);
      const fourth = await makeSource();
      batch = await makeBatch(fourth);
      await expect(
        audit.execute({
          ...base,
          taskId: randomUUID(),
          sourceIds: [fourth.id],
          verifyExisting: async () => {
            await db.getRepository(UserSettingsEntity).update(owner, { activeAccountId: randomUUID() });
            return { body: 'fact' };
          },
          validateReusePublication: (manager, authority) => assertProvenanceSourceSnapshot(manager, authority, [fourth.id]),
        }),
      ).rejects.toThrow('Account changed');
      expect(await writes.count()).toBe(2);
      expect(mutate).toHaveBeenCalledTimes(1);
    } finally {
      await harness.close();
    }
  });
});

describe('history-provider-deletion', () => {
  it('does not publish checkpoint evidence from a mutated shared project location', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const projectId = randomUUID();
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.PROJECT,
        scopeId: projectId,
        operation: 'memory_write_page',
        requestHash: randomUUID(),
        request: { path: 'fact.md', body: 'Synthetic' },
        sourceIds: [],
        status: 'completed',
      });
      const repo = db.getRepository(HistoryDeletionEntity);
      const operation = await repo.save({
        principalId,
        requestKey: randomUUID(),
        sourceIds: [],
        chronicleIds: [],
        batchIds: [],
        state: 'provider-pending',
        providerOperations: [
          {
            writeId: write.id,
            backend: write.backend,
            scopeType: write.scopeType,
            scopeId: projectId,
            removedSourceIds: [],
            retainedSourceIds: [],
            action: 'reassess',
            state: 'reassessed',
            residuals: 'not-inspected',
          },
        ],
      });
      const shared = { id: projectId, localFolderPath: '/synthetic/original' };
      let authorizedInspection = false;
      const service = new HistoryProviderDeletionService(
        db,
        {
          status: (id: string) => repo.findOneByOrFail({ id, principalId }),
        } as any,
        { assertProject: async () => shared } as any,
        {
          inspectOperationalCheckpoint: async (_input: unknown, _record: unknown, authorize: () => Promise<void>) => {
            shared.localFolderPath = '/synthetic/changed';
            await authorize();
            authorizedInspection = true;
            return {
              state: 'present',
              checkpoint: 'a'.repeat(40),
              commits: 1,
              objects: 1,
            };
          },
        } as any,
      );
      const result = await service.reconcileRecords(operation.id);
      expect(authorizedInspection).toBe(false);
      expect(result.providerOperations[0].checkpointEvidence).toBeUndefined();
      expect(result.providerOperations[0].residuals).toBe('not-inspected');
      expect(result.state).toBe('provider-pending');
    } finally {
      await harness.close();
    }
  });

  for (const action of ['remove', 'reassess'] as const) {
    it(`persists ${action} checkpoint residue without treating later incomplete coverage as erasure`, async () => {
      const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
      try {
        const db = harness.dataSource;
        const principalId = harness.getPrincipal();
        const write = await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          backend: MemoryBackendKind.OPERATIONAL,
          scopeType: MemoryStoreScopeType.USER,
          scopeId: principalId,
          operation: 'memory_write_page',
          requestHash: randomUUID(),
          request: { path: 'fact.md', body: 'Synthetic old fact' },
          sourceIds: [],
          status: 'completed',
        });
        const repo = db.getRepository(HistoryDeletionEntity);
        const operation = await repo.save(
          repo.create({
            principalId,
            requestKey: randomUUID(),
            sourceIds: [],
            chronicleIds: [],
            batchIds: [],
            state: 'provider-pending',
            providerOperations: [
              {
                writeId: write.id,
                backend: write.backend,
                scopeType: write.scopeType,
                scopeId: principalId,
                removedSourceIds: [],
                retainedSourceIds: [],
                action,
                state: action === 'remove' ? 'logical-removed' : 'reassessed',
                residuals: 'not-inspected',
              },
            ],
          }),
        );
        let state = 'present';
        const inspect = mock(async (input: any, record: any, authorize: () => Promise<void>) => {
          expect(input.scope.id).toBe(principalId);
          expect(record).toEqual({
            path: 'fact.md',
            body: 'Synthetic old fact',
          });
          await authorize();
          return {
            state,
            checkpoint: state === 'present' ? 'a'.repeat(40) : undefined,
            commits: 2,
            objects: 12,
          };
        });
        const service = new HistoryProviderDeletionService(
          db,
          {
            status: (id: string) => repo.findOneByOrFail({ id, principalId }),
          } as any,
          {} as any,
          {
            inspectOperationalCheckpoint: inspect,
            withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
            callTool: async () => {
              throw new McpError(
                -32603,
                `page fact.md not found in resolved scope lilka/${principalId} — this scope was auto-resolved from the active project; pass explicit workspace+project if this is a parallel multi-project session where the write may have landed in a different scope`,
              );
            },
          } as any,
        );
        expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.residuals).toBe('present');
        state = 'unknown';
        const next = await service.reconcileRecords(operation.id);
        expect(next.providerOperations[0]?.residuals).toBe('present');
        expect(next.providerOperations[0]?.checkpointEvidence).toMatchObject({
          checkpoint: 'a'.repeat(40),
          commits: 2,
          objects: 12,
        });
        expect(next.providerOperations[0]?.checkpointEvidence?.inspectedAt).toBeDefined();
        expect(next.providerOperations[0]?.state).toBe(action === 'remove' ? 'logical-removed' : 'reassessed');
        expect(next.state).toBe('provider-pending');
        expect(inspect).toHaveBeenCalledTimes(2);
      } finally {
        await harness.close();
      }
    });
  }

  it('requeues an unknown deletion only after observing the exact original and rechecks before deleting', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const sourceId = randomUUID();
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        scopeId: principalId,
        operation: 'memory_write_page',
        requestHash: randomUUID(),
        request: { path: 'fact.md', body: 'Original fact' },
        sourceIds: [sourceId],
        status: 'completed',
      });
      const repo = db.getRepository(HistoryDeletionEntity);
      const operation = await repo.save(
        repo.create({
          principalId,
          requestKey: randomUUID(),
          sourceIds: [sourceId],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: write.id,
              backend: write.backend,
              scopeType: write.scopeType,
              scopeId: principalId,
              removedSourceIds: [sourceId],
              retainedSourceIds: [],
              action: 'remove',
              state: 'unknown',
              residuals: 'not-inspected',
            },
          ],
        }),
      );
      let body = 'Original fact';
      const deleteCalls: string[] = [];
      const callTool = async (input: any) => {
        if (input.name === 'memory_read_page') return { body };
        deleteCalls.push(input.name);
        return {};
      };
      const service = new HistoryProviderDeletionService(
        db,
        {
          status: (id: string) => repo.findOneByOrFail({ id, principalId }),
        } as any,
        {} as any,
        {
          callTool,
          withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
        } as any,
      );
      expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('pending');
      expect(deleteCalls).toEqual([]);
      body = 'Changed independently';
      expect((await service.removeRecords(operation.id)).providerOperations[0]?.state).toBe('unknown');
      expect(deleteCalls).toEqual([]);
      expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('unknown');
      body = 'Original fact';
      expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('pending');
      expect((await service.removeRecords(operation.id)).providerOperations[0]?.state).toBe('logical-removed');
      expect(deleteCalls).toEqual(['memory_delete_page']);
    } finally {
      await harness.close();
    }
  });

  it('persists WAL uncertainty before cleanup and resumes without claiming complete provider erasure', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const sourceId = randomUUID();
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: MemoryBackendKind.INVESTIGATIVE,
        scopeType: MemoryStoreScopeType.USER,
        scopeId: principalId,
        operation: 'mempalace_add_drawer',
        requestHash: randomUUID(),
        request: { wing: 'fixture', room: 'room', content: 'Synthetic fact' },
        sourceIds: [sourceId],
        status: 'completed',
      });
      const repo = db.getRepository(HistoryDeletionEntity);
      const operation = await repo.save(
        repo.create({
          principalId,
          requestKey: randomUUID(),
          sourceIds: [sourceId],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: write.id,
              backend: write.backend,
              scopeType: write.scopeType,
              scopeId: principalId,
              removedSourceIds: [],
              retainedSourceIds: [],
              action: 'remove',
              state: 'logical-removed',
              residuals: 'not-inspected',
            },
          ],
        }),
      );
      let fails = true;
      const cleanup = mock(async (input: any, drawerId: string, authorize: () => Promise<void>) => {
        expect(input.scope.id).toBe(principalId);
        expect(drawerId).toStartWith('drawer_fixture_room_');
        expect((await repo.findOneByOrFail({ id: operation.id })).providerOperations[0]?.walCleanup?.state).toBe('unknown');
        await authorize();
        if (fails) throw new Error('Private WAL failure details');
      });
      const callTool = mock(async (input: any) => ({
        error: `Drawer not found: ${input.args.drawer_id}`,
      }));
      const service = new HistoryProviderDeletionService(
        db,
        {
          status: (id: string) => repo.findOneByOrFail({ id, principalId }),
        } as any,
        {} as any,
        {
          callTool,
          forgetInvestigativeWal: cleanup,
          withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
        } as any,
      );
      const failed = await service.reconcileRecords(operation.id);
      expect(failed.providerOperations[0]?.walCleanup?.state).toBe('unknown');
      expect(JSON.stringify(failed)).not.toContain('Private WAL');
      fails = false;
      const completed = await service.reconcileRecords(operation.id);
      expect(completed.providerOperations[0]?.walCleanup?.state).toBe('verified');
      expect(completed.providerOperations[0]?.walCleanup?.verifiedAt).toBeDefined();
      expect(completed.providerOperations[0]?.residuals).toBe('not-inspected');
      expect(completed.state).toBe('provider-pending');
      await service.reconcileRecords(operation.id);
      expect(cleanup).toHaveBeenCalledTimes(2);
      callTool.mockImplementation(async () => ({ content: 'Reintroduced fact' }) as any);
      expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.walCleanup).toBeUndefined();
      expect(cleanup).toHaveBeenCalledTimes(2);
    } finally {
      await harness.close();
    }
  });

  for (const scenario of ['changed-record', 'lost-delete-response'] as const) {
    it(`retains uncertainty without replay for ${scenario}`, async () => {
      const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
      try {
        const db = harness.dataSource;
        const principalId = harness.getPrincipal();
        const sourceId = randomUUID();
        const write = await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          backend: MemoryBackendKind.OPERATIONAL,
          scopeType: MemoryStoreScopeType.USER,
          scopeId: principalId,
          operation: 'memory_write_page',
          requestHash: randomUUID(),
          request: { path: 'fact.md', body: 'Original fact' },
          sourceIds: [sourceId],
          status: 'completed',
        });
        const repo = db.getRepository(HistoryDeletionEntity);
        const operation = await repo.save(
          repo.create({
            principalId,
            requestKey: randomUUID(),
            sourceIds: [sourceId],
            chronicleIds: [],
            batchIds: [],
            state: 'provider-pending',
            providerOperations: [
              {
                writeId: write.id,
                backend: write.backend,
                scopeType: write.scopeType,
                scopeId: principalId,
                removedSourceIds: [],
                retainedSourceIds: [],
                action: 'remove',
                state: 'pending',
                residuals: 'not-inspected',
              },
            ],
          }),
        );
        const callTool = mock(async (input: any) => {
          if (input.name === 'memory_read_page')
            return {
              body: scenario === 'changed-record' ? 'A new independent fact' : 'Original fact',
            };
          throw new Error('Sensitive evidence echoed after delete');
        });
        const writeRepo = db.getRepository(MemoryCurationWriteEntity);
        const find = writeRepo.find.bind(writeRepo);
        const peerQueries: unknown[] = [];
        writeRepo.find = async (options) => {
          peerQueries.push(options?.where);
          return find(options);
        };
        const service = new HistoryProviderDeletionService(
          db,
          {
            status: (id: string) => repo.findOneByOrFail({ id, principalId }),
          } as any,
          {} as any,
          {
            callTool,
            withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
          } as any,
        );
        const result = await service.removeRecords(operation.id);
        expect(result.providerOperations[0]?.state).toBe('unknown');
        expect(result.providerOperations[0]?.errorCode).toBe('PROVIDER_DELETION_RECONCILIATION_REQUIRED');
        expect(JSON.stringify(result)).not.toContain('Sensitive evidence');
        expect(callTool).toHaveBeenCalledTimes(scenario === 'changed-record' ? 1 : 2);
        expect(peerQueries).toEqual(
          scenario === 'changed-record'
            ? []
            : [
                {
                  backend: write.backend,
                  scopeType: write.scopeType,
                  scopeId: principalId,
                  supersededByBatchId: IsNull(),
                },
              ],
        );
        await service.removeRecords(operation.id);
        expect(callTool).toHaveBeenCalledTimes(scenario === 'changed-record' ? 1 : 2);
        callTool.mockImplementation(async (input: any) => {
          expect(input.name).toBe('memory_read_page');
          expect(input.access).toEqual(['read']);
          throw new McpError(
            -32603,
            `page fact.md not found in resolved scope lilka/${principalId} — this scope was auto-resolved from the active project; pass explicit workspace+project if this is a parallel multi-project session where the write may have landed in a different scope`,
          );
        });
        const reconciled = await service.reconcileRecords(operation.id);
        expect(reconciled.providerOperations[0]?.state).toBe('logical-removed');
        expect(reconciled.providerOperations[0]?.absenceVerifiedAt).toBeDefined();
        expect(reconciled.providerOperations[0]?.residuals).toBe('not-inspected');
        expect(reconciled.state).toBe('provider-pending');
        expect(callTool).toHaveBeenCalledTimes(scenario === 'changed-record' ? 2 : 3);
        callTool.mockImplementation(async () => {
          throw new Error('Connection timeout');
        });
        const unavailable = await service.reconcileRecords(operation.id);
        expect(unavailable.providerOperations[0]?.state).toBe('unknown');
        expect(unavailable.providerOperations[0]?.absenceVerifiedAt).toBeUndefined();
        expect(unavailable.providerOperations[0]?.errorCode).toBe('PROVIDER_ABSENCE_NOT_PROVEN');
      } finally {
        await harness.close();
      }
    });
  }

  for (const moveMode of ['original', 'moved', 'moved-recreated'] as const) {
    for (const action of ['remove', 'reassess'] as const) {
      it(`cleans native ${action} ${moveMode} data without fake legacy SQL evidence or erasing other records`, async () => {
        const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
        try {
          const directory = harness.workspace.mkdir('projection');
          const db = harness.dataSource;
          const moved = moveMode !== 'original';
          const recreated = moveMode === 'moved-recreated';
          const store = new NativeMemoryStoreService(db);
          const projection = new NativeMemoryProjectionService(store);
          projection.root = async () => directory;
          const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
          const principalId = harness.getPrincipal();
          const sourceId = randomUUID();
          const input = {
            backend: MemoryBackendKind.OPERATIONAL,
            scope: { type: MemoryStoreScopeType.USER, id: principalId },
          };
          const body = 'Old source-grounded content';
          const result = await gateway.callTool({
            ...input,
            name: 'memory_write_page',
            access: ['write'],
            args: {
              path: 'facts/original.md',
              body,
              expectedRevision: 0,
              requestKey: 'affected',
            },
          });
          await store.write(input, {
            path: 'other/kept.md',
            body: 'Other source',
            requestKey: 'other',
          });
          await projection.reconcile(input);
          const write = await db.getRepository(MemoryCurationWriteEntity).save({
            taskId: randomUUID(),
            triggerExecutionId: randomUUID(),
            backend: input.backend,
            scopeType: input.scope.type,
            scopeId: principalId,
            operation: 'memory_write_page',
            requestHash: randomUUID(),
            request: { path: 'facts/original.md', body, expectedRevision: 0 },
            sourceIds: [sourceId],
            status: 'completed',
            result,
          });
          const activePath = moved ? 'facts/moved.md' : 'facts/original.md';
          if (moved) {
            await store.move(input, {
              path: 'facts/original.md',
              toPath: activePath,
              expectedRevision: 1,
            });
            if (recreated)
              await store.write(input, {
                path: 'facts/original.md',
                body,
                expectedRevision: 0,
                requestKey: 'unrelated-generation',
              });
            await projection.reconcile(input);
          }
          if (action === 'reassess')
            await store.write(input, {
              path: activePath,
              body: 'Retained source content',
              expectedRevision: moved ? 2 : 1,
              requestKey: 'replacement',
            });
          const repo = db.getRepository(HistoryDeletionEntity);
          const operation = await repo.save({
            principalId,
            requestKey: randomUUID(),
            sourceIds: [sourceId],
            chronicleIds: [],
            batchIds: [],
            state: 'provider-pending',
            providerOperations: [
              {
                writeId: write.id,
                backend: input.backend,
                scopeType: input.scope.type,
                scopeId: principalId,
                removedSourceIds: [sourceId],
                retainedSourceIds: [],
                action,
                state: action === 'remove' ? 'pending' : 'reassessed',
                residuals: 'not-inspected',
              },
            ],
          });
          const service = new HistoryProviderDeletionService(
            db,
            {
              status: (id: string) => repo.findOneByOrFail({ id, principalId }),
            } as any,
            {} as any,
            gateway,
            store,
            projection,
          );
          if (action === 'remove') await service.removeRecords(operation.id);
          await service.cleanupOperationalSql(operation.id);
          await service.cleanupOperationalSql(operation.id);
          const updated = await repo.findOneByOrFail({ id: operation.id });
          expect(updated.providerOperations[0].nativeCleanup?.state).toBe('processed');
          expect(updated.providerOperations[0].sqlCleanup).toBeUndefined();
          expect(updated.providerOperations[0].residuals).toBe('not-inspected');
          expect((await store.read(input, 'other/kept.md'))?.body).toBe('Other source');
          expect((await db.query('SELECT * FROM native_memory_requests WHERE request_key=?', ['other'])).length).toBe(1);
          expect((await store.read(input, activePath))?.body ?? null).toBe(action === 'remove' ? null : 'Retained source content');
          expect(await readFile(join(directory, activePath), 'utf8')).not.toContain(body);
          if (moved && !recreated) expect(await readFile(join(directory, 'facts/original.md'), 'utf8')).not.toContain(body);
          if (recreated) {
            expect((await store.read(input, 'facts/original.md'))?.body).toBe(body);
            expect(await readFile(join(directory, 'facts/original.md'), 'utf8')).toContain(body);
            expect(
              JSON.parse((await db.query('SELECT payload FROM native_memory_requests WHERE request_key=?', ['unrelated-generation']))[0].payload).deleted,
            ).toBe(false);
          }
        } finally {
          await harness.close();
        }
      });
    }
  }
});

describe('history-real-providers', () => {
  it('links exact cross-batch contributions after real provider read-back without a second mutation', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const directory = harness.workspace.mkdir('providers-reuse');
      const db = harness.dataSource;
      const store = new NativeMemoryStoreService(db);
      const projection = new NativeMemoryProjectionService(store);
      projection.root = async (input) => join(directory, input.scope.id, 'memory');
      const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);

      for (const backend of [MemoryBackendKind.OPERATIONAL]) {
        const scope = { type: MemoryStoreScopeType.USER, id: randomUUID() };
        const authority = { principalId: scope.id, target: scope, batchId: randomUUID() };
        const audit = new MemoryCurationAuditService(db.getRepository(MemoryCurationWriteEntity), {
          findOne: async ({ where }: any) => ({ id: where.id, triggerExecution: { id: randomUUID(), curation: authority } }),
        } as any);
        const name = 'memory_write_page';

        const args = { expectedRevision: 0, path: 'notes/reuse.md', body: '# Reuse\nSynthetic fact.' };
        let mutations = 0;
        let reads = 0;
        const execute = () =>
          gateway.withStoreExclusive({ backend, scope }, () =>
            audit.execute({
              taskId: randomUUID(),
              backend,
              scopeType: scope.type,
              operation: name,
              args,
              sourceIds: [randomUUID()],
              write: async () => {
                mutations++;
                return gateway.callTool({ backend, scope, access: ['write'], name, args });
              },
              verifyExisting: async (write) => {
                const plan = provenanceRecordRead(write);
                reads++;
                const invalidReadArgs = Object.fromEntries(Object.keys(plan.read.args).map((key) => [key, { invalid: true }]));
                await expect(gateway.validateRead({ backend, scope, name: plan.read.name, args: invalidReadArgs })).rejects.toThrow(
                  'Invalid native memory arguments',
                );
                await gateway.validateRead({ backend, scope, ...plan.read });
                const result = await gateway.callTool({ backend, scope, access: ['read'], ...plan.read });
                plan.assertUnchanged(result);
                return result;
              },
            }),
          );
        await gateway.validateWrite({ backend, scope, name, args });
        await execute();
        authority.batchId = randomUUID();
        await execute();
        expect(mutations).toBe(1);
        expect(reads).toBe(1);
        const contributions = await db.getRepository(MemoryCurationWriteEntity).findBy({ scopeId: scope.id });
        expect(contributions).toHaveLength(2);
        expect(new Set(contributions.map((row) => row.batchId)).size).toBe(2);
        expect(new Set(contributions.map((row) => row.sourceIds![0])).size).toBe(2);
        expect(new Set(contributions.map(memoryRecordIdentity)).size).toBe(1);
        expect(contributions.every((row) => row.status === 'completed')).toBe(true);
        const current = contributions[0]!;
        const changed = reassessmentProviderOperation(current, {
          outcome: 'replace',
          content: 'Changed synthetic fact.',
          sourceIds: current.sourceIds!,
          reviewedSourceIds: current.sourceIds!,
        });
        await gateway.callTool({ backend, scope, access: ['write'], ...changed.mutation, args: { ...changed.mutation.args, expectedRevision: 1 } });
        authority.batchId = randomUUID();
        await expect(execute()).rejects.toThrow('does not support provenance reuse');
        expect(mutations).toBe(1);
        expect(await db.getRepository(MemoryCurationWriteEntity).countBy({ scopeId: scope.id })).toBe(2);
        expect(reassessmentProviderState(changed, await gateway.callTool({ backend, scope, access: ['read'], ...changed.read }))).toBe('desired');
      }
    } finally {
      await harness.close();
    }
  }, 120_000);

  it('writes and reads synthetic evidence through the real native SQLite engine', async () => {
    const workspace = createTempWorkspace('lilka-history-providers-');
    const directory = workspace.root;
    const db = await new DataSource({
      type: 'sqlite',
      database: join(directory, 'deletion.sqlite'),
      synchronize: true,
      entities: [HistoryDeletionEntity, MemoryCurationWriteEntity, CurationBatchEntity, HistorySourceEntity],
    }).initialize();
    const store = new NativeMemoryStoreService(db);
    const projection = new NativeMemoryProjectionService(store);
    projection.root = async (input) => join(directory, input.scope.id, 'memory');
    const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
    // Diagnostic metadata only: never print tool arguments, results or private paths.
    if (process.env.LILKA_HISTORY_PROVIDER_TIMINGS) {
      const original = gateway.callTool.bind(gateway);
      gateway.callTool = async (input) => {
        const started = Date.now();
        console.info(`[provider-test] start ${input.backend} ${input.name}`);
        try {
          const result = await original(input);
          console.info(`[provider-test] completed ${input.backend} ${input.name} ${Date.now() - started}ms`);
          return result;
        } catch (error) {
          console.info(`[provider-test] failed ${input.backend} ${input.name} ${Date.now() - started}ms`);
          throw error;
        }
      };
    }
    try {
      for (const backend of [MemoryBackendKind.OPERATIONAL]) {
        const scope = { type: MemoryStoreScopeType.USER, id: randomUUID() };
        const tools = await gateway.listTools({ backend, scope, access: ['read', 'write'] });
        const deletionName = 'memory_delete_page';
        expect(tools.some((tool) => tool.name === deletionName)).toBe(false);
        const maintenance = await gateway.listTools({ backend, scope, access: ['forget'] });
        expect(maintenance.some((tool) => tool.name === deletionName)).toBe(true);
        expect(tools.some((tool) => tool.access === 'write')).toBe(true);
        const desired = 'memory_write_page';
        const write = tools.find((tool) => tool.name === desired);
        expect(write).toBeDefined();
        if (process.env.LILKA_HISTORY_PRINT_SCHEMAS) console.info(JSON.stringify({ backend, write: write?.inputSchema }));
        const args = {
          expectedRevision: 0,
          path: 'history/fixture.md',
          body: '# History fixture\nThe synthetic validation fixture uses port 4567. Ação 🧠|x.',
        };
        await expect(gateway.validateWrite({ backend, scope, name: desired, args: {} })).rejects.toThrow('Invalid native memory arguments');
        await gateway.validateWrite({ backend, scope, name: desired, args });
        const result = await gateway.callTool({ backend, scope, access: ['write'], name: desired, args });

        const sourceId = randomUUID();
        const batchId = randomUUID();
        const source = await db.getRepository(HistorySourceEntity).save({
          id: sourceId,
          principalId: scope.id,
          deviceId: randomUUID(),
          sourceKey: randomUUID(),
          kind: 'conversation',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(),
          localDate: '2026-09-07',
          textPath: 'synthetic-unread-source',
          byteSize: 0,
          state: 'available',
        });
        await db.getRepository(CurationBatchEntity).save({
          id: batchId,
          batchKey: batchId,
          purpose: 'memory',
          authority: { principalId: scope.id, target: scope, batchId, policyVersion: 1 },
          sources: [{ id: sourceId, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
          state: 'unknown',
          attempts: 1,
        });
        const writeIntent = await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          backend,
          scopeType: scope.type,
          scopeId: scope.id,
          operation: desired,
          requestHash: randomUUID(),
          request: args,
          batchId,
          sourceIds: [sourceId],
          status: 'unknown',
        });
        const history = { principal: async () => scope.id, setting: async () => ({ version: 1, policy: { enabled: true }, chroniclesEnabled: true }) } as any;
        const callToolBeforeRecovery = gateway.callTool.bind(gateway);
        let recoveryReads = 0;
        gateway.callTool = async (input) => {
          expect(input.access).toEqual(['read']);
          recoveryReads++;
          return callToolBeforeRecovery(input);
        };
        try {
          await new HistoryRecoveryService(db, history, gateway).retry(batchId);
        } finally {
          gateway.callTool = callToolBeforeRecovery;
        }
        expect(recoveryReads).toBe(1);
        expect((await db.getRepository(MemoryCurationWriteEntity).findOneByOrFail({ id: writeIntent.id })).status).toBe('completed');
        expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).state).toBe('pending');
        const replacement = reassessmentProviderOperation(writeIntent, {
          outcome: 'replace',
          content: 'Reassessed synthetic fixture: port 7890. Ação 🧠|x.',
          sourceIds: [sourceId],
          reviewedSourceIds: [sourceId],
        });
        expect(reassessmentProviderState(replacement, await gateway.callTool({ backend, scope, access: ['read'], ...replacement.read }))).toBe('original');
        const batchRepo = db.getRepository(CurationBatchEntity);
        const preApplication = await batchRepo.findOneByOrFail({ id: batchId });
        const applicationAuthority = {
          ...preApplication.authority,
          leaseToken: randomUUID(),
          reassessment: { deletionId: randomUUID(), writeId: writeIntent.id },
        };
        await batchRepo.update(batchId, {
          state: 'running',
          authority: applicationAuthority,
          leaseToken: applicationAuthority.leaseToken,
          leaseUntil: new Date(Date.now() + 60_000),
          reassessmentDecision: {
            input: { outcome: 'replace', content: replacement.desired!, sourceIds: [sourceId], reviewedSourceIds: [sourceId] },
            taskId: writeIntent.taskId,
            deletionId: applicationAuthority.reassessment.deletionId,
            writeId: writeIntent.id,
            agencyVersion: 'synthetic',
            promptVersion: 'synthetic',
            publishedAt: new Date().toISOString(),
          },
        });
        // Task authorization is separately tested; this fixture exercises the
        // actual SQLite application reservation and the real native SQLite boundary.
        const application = new HistoryReassessmentApplicationService(
          db,
          {
            authorizeTask: async () => ({
              authority: applicationAuthority,
              batch: await batchRepo.findOneByOrFail({ id: batchId }),
            }),
          } as any,
          history,
          gateway,
        );
        expect(await application.apply(writeIntent.taskId)).toEqual({ providerApplied: true });
        expect(await application.apply(writeIntent.taskId)).toEqual({ providerApplied: true });
        expect((await batchRepo.findOneByOrFail({ id: batchId })).reassessmentApplication?.state).toBe('applied');
        await batchRepo.update(batchId, { state: 'pending', authority: preApplication.authority, leaseToken: null, leaseUntil: null });
        const updated = memoryResultObject(await gateway.callTool({ backend, scope, access: ['read'], ...replacement.read }));
        expect(updated.body ?? updated.content ?? updated.document).toBe(replacement.desired);
        expect(reassessmentProviderState(replacement, updated)).toBe('desired');
        // Restore only this temporary synthetic store so the subsequent deletion
        // recovery fixture still compares against its original audited body.
        const restore = reassessmentProviderOperation(writeIntent, {
          outcome: 'replace',
          content: replacement.expected,
          sourceIds: [sourceId],
          reviewedSourceIds: [sourceId],
        });
        await gateway.callTool({
          backend,
          scope,
          access: [restore.access],
          ...restore.mutation,
          args: { ...restore.mutation.args, expectedRevision: updated.revision },
        });
        const restored = memoryResultObject(await gateway.callTool({ backend, scope, access: ['read'], ...restore.read }));
        expect(restored.body ?? restored.content ?? restored.document).toBe(replacement.expected);
        expect(reassessmentProviderState(replacement, restored)).toBe('original');

        const operation = await db.getRepository(HistoryDeletionEntity).save({
          principalId: scope.id,
          requestKey: randomUUID(),
          sourceIds: [sourceId],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: writeIntent.id,
              backend,
              scopeType: scope.type,
              scopeId: scope.id,
              removedSourceIds: [sourceId],
              retainedSourceIds: [],
              action: 'remove',
              state: 'unknown',
              residuals: 'not-inspected',
            },
          ],
        });
        const deletions = new HistoryDeletionService(db, history, {} as any);
        const providerDeletion = new HistoryProviderDeletionService(db, deletions, history, gateway, store, projection);
        // Simulate a persisted reservation interrupted before deletion. The real
        // provider read must prove the original is still present before requeue.
        expect((await providerDeletion.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('pending');
        // Equal provider identifiers in different users must never alias. Use
        // exactly the same page path and content in both isolated stores.
        const otherScope = { type: MemoryStoreScopeType.USER, id: randomUUID() };
        await gateway.callTool({ backend, scope: otherScope, access: ['write'], name: desired, args });
        if (process.env.LILKA_HISTORY_PRINT_SCHEMAS) console.info(JSON.stringify({ backend, result }));
        const text = JSON.stringify(result);
        expect(text).not.toContain('"success":false');

        const read = await gateway.callTool({ backend, scope, access: ['read'], name: 'memory_read_page', args: { path: 'history/fixture.md' } });
        expect(JSON.stringify(read)).toContain('port 4567');
        if (process.env.LILKA_HISTORY_PRINT_SCHEMAS) console.info(JSON.stringify({ backend, read: memoryResultObject(read) }));
        await expect(gateway.callTool({ backend, scope, access: ['write'], name: deletionName, args: { path: 'history/fixture.md' } })).rejects.toThrow(
          'forget access',
        );
        expect((await providerDeletion.removeRecords(operation.id)).providerOperations[0]?.state).toBe('logical-removed');
        expect((await providerDeletion.reconcileRecords(operation.id)).providerOperations[0]?.absenceVerifiedAt).toBeDefined();
        const missing = await gateway
          .callTool({ backend, scope, access: ['read'], name: 'memory_read_page', args: { path: 'history/fixture.md' } })
          .catch((error) => error);
        expect(memoryRecordAbsent(backend, scope.id, { path: 'history/fixture.md' }, missing)).toBe(true);
        const preserved = await gateway.callTool({
          backend,
          scope: otherScope,
          access: ['read'],
          name: 'memory_read_page',
          args: { path: 'history/fixture.md' },
        });
        expect(memoryResultObject(preserved).body).toBe(args.body);
        if (process.env.LILKA_HISTORY_PRINT_MISSING) console.info(JSON.stringify({ backend, missing: missing.message }));
      }
    } finally {
      await db.destroy();
      workspace.cleanup();
    }
  }, 120_000);
});

describe('history-store-lifecycle', () => {
  it('native schema initialization is idempotent and failed revisions never publish memory', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      const store = new NativeMemoryStoreService(db);
      await store.initialize();
      await store.initialize();
      expect((await db.query('SELECT * FROM native_memory_schema')).length).toBe(1);
      const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'user' } };
      await expect(store.write(input, { path: 'memory.md', body: 'Fact', expectedRevision: 3 })).rejects.toThrow('revision');
      expect((await store.list(input)).total).toBe(0);
    } finally {
      await db.destroy();
    }
  });

  it('never treats legacy or previously written missing stores as new', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      let service = new MemoryStoreLifecycleService(db);
      await service.runPostListenBootstrap();
      const binding = { backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: 'user-a' }, dataDir: '/private/store-a' };
      expect(await service.observe(binding, { rootExists: false, databaseExists: false })).toBe('new');
      expect(await service.read(binding)).toBe('new');
      expect(await service.observe(binding, { rootExists: true, databaseExists: false })).toBe('new');
      await service.startWrite(binding);
      service = new MemoryStoreLifecycleService(db);
      await service.runPostListenBootstrap();
      expect(await service.observe(binding, { rootExists: false, databaseExists: false })).toBe('write-started');
      await service.confirmReady(binding);
      expect(await service.observe(binding, { rootExists: true, databaseExists: true })).toBe('ready');
      expect(await service.observe(binding, { rootExists: true, databaseExists: false })).toBe('missing');
      await expect(service.startWrite(binding)).rejects.toThrow('reconciliation');
      await expect(service.confirmReady(binding)).rejects.toThrow('reconciliation');
      expect(await service.observe(binding, { rootExists: true, databaseExists: true })).toBe('missing');
      const legacy = { ...binding, dataDir: '/private/legacy' };
      expect(await service.observe(legacy, { rootExists: true, databaseExists: false })).toBe('unverified');
      const foreign = { ...binding, scope: { ...binding.scope, id: 'user-b' } };
      expect(await service.observe(foreign, { rootExists: false, databaseExists: false })).toBe('new');
      await expect(service.observe(binding, { rootExists: false, databaseExists: true })).rejects.toThrow('Invalid');
    } finally {
      await db.destroy();
    }
  });
});
