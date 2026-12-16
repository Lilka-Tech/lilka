import 'reflect-metadata';
import { describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DataSource, IsNull } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { ChroniclePublicationService } from '@/server/lilka/memories/domain/services/chronicle-publication.service';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import type { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryReassessmentService } from '@/server/lilka/memories/domain/services/history-reassessment.service';
import { HistoryReassessmentApplicationService } from '@/server/lilka/memories/domain/services/history-reassessment-application.service';
import { HistoryRecoveryService } from '@/server/lilka/memories/domain/services/history-recovery.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { reassessmentProviderOperation, reassessmentProviderState } from '@/server/lilka/memories/domain/services/reassessment-provider-operation';
import { scheduledReassessment } from '@/server/lilka/memories/domain/services/scheduled-reassessment';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { createHistoryHarness } from '../../../../harnesses/history.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';

describe('history-reassessment', () => {
  function reassessmentService(db: DataSource, history: HistoryService) {
    return new HistoryReassessmentService(db, new CurationBatchService(db), history);
  }

  it('prepares owned metadata and stages authorized evidence without starting agency work', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const owner = harness.getPrincipal();
      let principal = owner;
      const settings = db.getRepository(HistorySettingEntity);
      await harness.seedSetting({
        principalId: owner,
        scopeType: 'user',
        scopeId: owner,
        deviceId: randomUUID(),
        policy: HistoryPolicySchema.parse({ maxReadCalls: 1 }),
        rules: [],
        version: 1,
        enabledAfter: new Date(),
      });
      let payloadReads = 0;
      let changePolicyOnRead = false;
      const history = {
        principal: async () => principal,
        assertProject: async () => {
          throw new Error('Project denied');
        },
        setting: async () => settings.findOneByOrFail({ principalId: owner }),
        readSource: async (id: string) => {
          payloadReads++;
          if (changePolicyOnRead) await settings.update({ principalId: owner }, { version: 2 });
          return { source: await db.getRepository(HistorySourceEntity).findOneByOrFail({ id }), content: null, screenshot: null };
        },
      } as unknown as HistoryService;
      const service = reassessmentService(db, history);
      const sources = db.getRepository(HistorySourceEntity);
      const evidence = await harness.seedSource({
        principalId: owner,
        deviceId: 'device',
        sourceKey: 'kept',
        kind: 'conversation',
        projectId: null,
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'must-not-be-read',
        screenshotPath: null,
        byteSize: 1,
        state: 'available',
      });
      const removed = randomUUID();
      const writes = db.getRepository(MemoryCurationWriteEntity);
      const write = await writes.save(
        writes.create({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          backend: MemoryBackendKind.OPERATIONAL,
          scopeType: MemoryStoreScopeType.USER,
          scopeId: owner,
          operation: 'memory_write_page',
          requestHash: 'a',
          request: { path: 'fact.md', body: 'synthetic' },
          sourceIds: [removed, evidence.id],
          status: 'completed',
        }),
      );
      const deletions = db.getRepository(HistoryDeletionEntity);
      const deletion = await deletions.save(
        deletions.create({
          principalId: owner,
          requestKey: randomUUID(),
          sourceIds: [removed],
          chronicleIds: [],
          batchIds: [],
          providerOperations: [
            {
              writeId: write.id,
              backend: write.backend,
              scopeType: write.scopeType,
              scopeId: owner,
              removedSourceIds: [removed],
              retainedSourceIds: ['stale'],
              action: 'reassess',
              state: 'pending',
              residuals: 'not-inspected',
            },
          ],
          state: 'provider-pending',
        }),
      );
      expect(await service.prepare(deletion.id, write.id)).toEqual({ principalId: owner, target: { type: 'user', id: owner }, sourceIds: [evidence.id] });
      expect(payloadReads).toBe(0);
      const staged = await service.enqueue(deletion.id, write.id);
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: staged.id })).reassessmentResumeConsent).toBeNull();
      await service.enqueue(deletion.id, write.id, { authorizeScheduledResume: true });
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: staged.id })).reassessmentResumeConsent).toMatchObject({
        version: 1,
        principalId: owner,
        batchId: staged.id,
        batchKey: staged.batchKey,
        policyVersion: 1,
        capturePolicyVersion: 1,
      });
      expect((await deletions.findOneByOrFail({ id: deletion.id })).providerOperations[0]!.reassessmentBatchId).toBe(staged.id);
      expect(staged.authority.reassessment).toEqual({ deletionId: deletion.id, writeId: write.id });
      expect(staged.sources.map((item) => item.id)).toEqual([evidence.id]);
      expect((await service.enqueue(deletion.id, write.id)).id).toBe(staged.id);
      expect(await db.getRepository(CurationBatchEntity).count()).toBe(1);
      // Use actual persisted batches/provenance; only the task repository is a
      // minimal adapter fixture, avoiding unrelated agency entity dependencies.
      const leaseToken = randomUUID();
      const taskFixture = {
        id: randomUUID(),
        status: 'running',
        input: 'Synthetic reassessment instructions',
        triggerExecution: { curation: { ...staged.authority, leaseToken } },
      };
      const taskDb = new Proxy(db, {
        get(target, key) {
          if (key === 'getRepository')
            return (entity: unknown) =>
              entity === TaskEntity
                ? { findOneBy: async ({ id }: { id: string }) => (id === taskFixture.id ? taskFixture : null) }
                : target.getRepository(entity as any);
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const taskAccess = reassessmentService(taskDb, history);
      await expect(taskAccess.authorizeTask(taskFixture.id)).rejects.toThrow('lease');
      await db
        .getRepository(CurationBatchEntity)
        .update(staged.id, { state: 'running', leaseToken, leaseUntil: new Date(Date.now() + 60_000), authority: taskFixture.triggerExecution.curation });
      expect((await taskAccess.authorizeTask(taskFixture.id)).authority.reassessment?.writeId).toBe(write.id);
      const decisionInput = { outcome: 'replace' as const, content: 'Remaining synthetic fact.', sourceIds: [evidence.id], reviewedSourceIds: [evidence.id] };
      await expect(taskAccess.publishDecision(taskFixture.id, { ...decisionInput, sourceIds: [removed] })).rejects.toThrow('outside its batch');
      await expect(taskAccess.publishDecision(taskFixture.id, { ...decisionInput, reviewedSourceIds: [removed] })).rejects.toThrow('every remaining source');
      await expect(taskAccess.publishDecision(taskFixture.id, { ...decisionInput, scopeId: randomUUID() } as any)).rejects.toThrow();
      const decision = await taskAccess.publishDecision(taskFixture.id, decisionInput);
      expect(decision.writeId).toBe(write.id);
      expect(decision.deletionId).toBe(deletion.id);
      expect(decision.taskId).toBe(taskFixture.id);
      expect(decision.promptVersion.startsWith('curation-task-sha256:')).toBe(true);
      expect(await taskAccess.publishDecision(taskFixture.id, decisionInput)).toEqual(decision);
      expect(await reassessmentService(taskDb, history).publishDecision(taskFixture.id, decisionInput)).toEqual(decision);
      await expect(
        taskAccess.publishDecision(taskFixture.id, { outcome: 'remove', reason: 'No useful fact', reviewedSourceIds: [evidence.id] }),
      ).rejects.toThrow('cannot be overwritten');
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: staged.id })).state).toBe('running');
      expect((await deletions.findOneByOrFail({ id: deletion.id })).providerOperations[0]!.state).toBe('pending');
      // Separate synthetic batch exercises the no-supported-content outcome.
      const removalBatchId = randomUUID();
      const removalAuthority = { ...taskFixture.triggerExecution.curation, batchId: removalBatchId };
      await db.getRepository(CurationBatchEntity).save({
        ...staged,
        id: removalBatchId,
        batchKey: randomUUID(),
        state: 'running',
        leaseToken,
        leaseUntil: new Date(Date.now() + 60_000),
        authority: removalAuthority,
      });
      const originalAuthority = taskFixture.triggerExecution.curation;
      taskFixture.triggerExecution.curation = removalAuthority;
      const removal = await taskAccess.publishDecision(taskFixture.id, {
        outcome: 'remove',
        reason: 'Remaining evidence does not support the fact',
        reviewedSourceIds: [evidence.id],
      });
      expect(removal.input.outcome).toBe('remove');
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: removalBatchId })).state).toBe('running');
      taskFixture.triggerExecution.curation = originalAuthority;
      await db.getRepository(CurationBatchEntity).delete(removalBatchId);
      const reader = new CurationSourceAccessService(taskDb, history, new ChroniclePublicationService(db), taskAccess);
      const page = await reader.read(taskFixture.id);
      expect(page.evidence.map((item) => item.reference.id)).toEqual([evidence.id]);
      expect(page.nextOffset).toBeNull();
      const [budget] = await db.query('SELECT calls FROM history_curation_read_budget WHERE taskId = ?', [taskFixture.id]);
      expect(budget.calls).toBe(1);
      await expect(reader.read(taskFixture.id)).rejects.toThrow('budget exhausted');
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: staged.id })).errorCode).toBe('CURATION_READ_BUDGET_EXHAUSTED');
      await expect(reader.authorize(taskFixture.id)).rejects.toThrow('not ready');
      await expect(reader.read(taskFixture.id, 2)).rejects.toThrow('Invalid source offset');
      taskFixture.status = 'completed';
      await expect(taskAccess.authorizeTask(taskFixture.id)).rejects.toThrow('running task');
      taskFixture.status = 'running';
      const realWriteId = taskFixture.triggerExecution.curation.reassessment!.writeId;
      taskFixture.triggerExecution.curation.reassessment = { ...taskFixture.triggerExecution.curation.reassessment!, writeId: randomUUID() };
      await expect(taskAccess.authorizeTask(taskFixture.id)).rejects.toThrow('lease');
      taskFixture.triggerExecution.curation.reassessment.writeId = realWriteId;
      await sources.update(evidence.id, { hash: 'b'.repeat(64) });
      await expect(taskAccess.authorizeTask(taskFixture.id)).rejects.toThrow('source changed');
      await sources.update(evidence.id, { hash: 'a'.repeat(64) });
      await db.getRepository(CurationBatchEntity).update(staged.id, { leaseUntil: new Date(0) });
      await expect(taskAccess.authorizeTask(taskFixture.id)).rejects.toThrow('lease');
      const expiredRetry = await service.enqueue(deletion.id, write.id, { resumeInterrupted: true });
      expect(expiredRetry.state).toBe('pending');
      expect(expiredRetry.leaseToken).toBeNull();
      expect(expiredRetry.reassessmentDecision).toEqual(decision);
      const interruptedApplication = {
        operationHash: 'c'.repeat(64),
        state: 'unknown' as const,
        attempts: 1,
        updatedAt: new Date().toISOString(),
        errorCode: 'REASSESSMENT_PROVIDER_RECONCILIATION_REQUIRED',
      };
      await db.getRepository(CurationBatchEntity).update(staged.id, { state: 'unknown', leaseToken, reassessmentApplication: interruptedApplication });
      await expect(service.enqueue(deletion.id, write.id, { resumeInterrupted: true })).rejects.toThrow('lease reconciliation');
      await db.getRepository(CurationBatchEntity).update(staged.id, { leaseToken: null, leaseUntil: null });
      expect((await service.enqueue(deletion.id, write.id)).state).toBe('unknown');
      const resumed = await service.enqueue(deletion.id, write.id, { resumeInterrupted: true });
      expect(resumed.id).toBe(staged.id);
      expect(resumed.state).toBe('pending');
      expect(resumed.reassessmentDecision).toEqual(decision);
      expect(resumed.reassessmentApplication).toEqual(interruptedApplication);
      await expect(taskAccess.authorizeTask(taskFixture.id, 'application')).rejects.toThrow('lease');
      await db.getRepository(CurationBatchEntity).update(staged.id, { state: 'pending', leaseToken: null, leaseUntil: null, authority: staged.authority });
      await sources.update(evidence.id, { kind: 'computer-history' });
      const readsBeforeDisabled = payloadReads;
      await expect(service.enqueue(deletion.id, write.id)).rejects.toThrow('processing is disabled');
      expect(payloadReads).toBe(readsBeforeDisabled);
      await sources.update(evidence.id, { kind: 'conversation' });
      changePolicyOnRead = true;
      await expect(service.enqueue(deletion.id, write.id)).rejects.toThrow('policy changed');
      expect(await db.getRepository(CurationBatchEntity).count()).toBe(1);
      changePolicyOnRead = false;
      await expect(service.enqueue(deletion.id, write.id)).rejects.toThrow('policy reconciliation');
      principal = randomUUID();
      await expect(service.prepare(deletion.id, write.id)).rejects.toThrow('not found');
      principal = owner;
      await sources.update(evidence.id, { state: 'expired' });
      await expect(service.prepare(deletion.id, write.id)).rejects.toThrow('unavailable');
      await sources.update(evidence.id, { state: 'available', principalId: randomUUID() });
      await expect(service.prepare(deletion.id, write.id)).rejects.toThrow('unavailable');
      await sources.update(evidence.id, { principalId: owner });
      await writes.update(write.id, { status: 'unknown' });
      await expect(service.prepare(deletion.id, write.id)).rejects.toThrow('reconciliation');
      expect((await deletions.findOneByOrFail({ id: deletion.id })).providerOperations[0]!.state).toBe('pending');
      await writes.update(write.id, { status: 'completed' });
      let principalReads = 0;
      const switching = reassessmentService(db, {
        principal: async () => (++principalReads === 1 ? owner : randomUUID()),
      } as unknown as HistoryService);
      await expect(switching.prepare(deletion.id, write.id)).rejects.toThrow('account changed');
      const projectId = randomUUID();
      deletion.providerOperations[0]!.scopeType = 'project';
      deletion.providerOperations[0]!.scopeId = projectId;
      await deletions.save(deletion);
      await writes.update(write.id, { scopeType: MemoryStoreScopeType.PROJECT, scopeId: projectId });
      await sources.update(evidence.id, { projectId });
      await expect(service.prepare(deletion.id, write.id)).rejects.toThrow('Project denied');
      let projectChecks = 0;
      const revoking = reassessmentService(db, {
        principal: async () => owner,
        assertProject: async () => {
          if (++projectChecks === 2) throw new Error('Project revoked');
          return { id: projectId };
        },
      } as unknown as HistoryService);
      await expect(revoking.prepare(deletion.id, write.id)).rejects.toThrow('Project revoked');
      expect(projectChecks).toBe(2);
    } finally {
      await harness.close();
    }
  });
});

describe('history-reassessment-application', () => {
  for (const mode of ['normal', 'lost-response', 'conflict'] as const) {
    it(`persists and reconciles provider application: ${mode}`, async () => {
      const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
      try {
        const db = harness.dataSource;
        const owner = harness.getPrincipal();
        const batchId = randomUUID();
        const taskId = randomUUID();
        const writeId = randomUUID();
        const deletionId = randomUUID();
        const sourceId = randomUUID();
        const scope = { type: MemoryStoreScopeType.USER, id: owner };
        const batches = db.getRepository(CurationBatchEntity);
        const evidence = await harness.seedSource({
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
        await harness.close();
      }
    });
  }
});

describe('history-reassessment-record', () => {
  it('bounds candidate pages and charges conflicting reads before provider access', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const taskId = randomUUID();
      const batchId = randomUUID();
      const content = 'x'.repeat(20_000);
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId,
        triggerExecutionId: randomUUID(),
        backend: 'operational',
        scopeType: 'user',
        scopeId: principalId,
        operation: 'memory_write_page',
        requestHash: 'synthetic',
        request: { path: 'synthetic.md', body: content },
        status: 'completed',
      });
      const authority = {
        principalId,
        target: { type: 'user', id: principalId },
        batchId,
        policyVersion: 1,
        leaseToken: randomUUID(),
        reassessment: { deletionId: randomUUID(), writeId: write.id },
      };
      await db.getRepository(CurationBatchEntity).save({
        id: batchId,
        batchKey: batchId,
        purpose: 'memory',
        authority: authority as any,
        sources: [],
        state: 'running',
        leaseToken: authority.leaseToken,
        leaseUntil: new Date(Date.now() + 60_000),
      });
      let changed = false;
      let revoked = false;
      let revokeDuringRead = false;
      const callTool = mock(async (request: any) => {
        expect(request.access).toEqual(['read']);
        expect(request.name).toBe('memory_read_page');
        expect(request.args).toEqual({ path: 'synthetic.md' });
        await request.beforeCall();
        if (revokeDuringRead) revoked = true;
        return [{ type: 'text', text: JSON.stringify({ body: changed ? 'External update' : content }) }];
      });
      const gateway = { withStoreExclusive: async (_scope: unknown, callback: () => unknown) => callback(), callTool };
      const service = new HistoryReassessmentService(db, {} as any, {} as any, gateway as any);
      service.authorizeTask = async () => {
        if (revoked) throw new Error('Permission revoked');
        return { authority, batch: { sources: [{ id: randomUUID() }] }, policy: HistoryPolicySchema.parse({ maxReadCalls: 3 }) } as any;
      };
      await expect(service.readRecord(taskId, -1)).rejects.toThrow('offset');
      expect(callTool).not.toHaveBeenCalled();
      const first = await service.readRecord(taskId);
      expect(first).toEqual({ role: 'candidate-not-evidence', content: content.slice(0, 16000), nextOffset: 16000 });
      expect(await service.readRecord(taskId, 16000)).toEqual({ role: 'candidate-not-evidence', content: content.slice(16000), nextOffset: null });
      changed = true;
      await expect(service.readRecord(taskId)).rejects.toThrow('reconciliation');
      await expect(service.readRecord(taskId)).rejects.toThrow('budget exhausted');
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).errorCode).toBe('CURATION_READ_BUDGET_EXHAUSTED');
      expect(callTool).toHaveBeenCalledTimes(3);
      changed = false;
      revokeDuringRead = true;
      await expect(service.readRecord(randomUUID())).rejects.toThrow('Permission revoked');
      expect(callTool).toHaveBeenCalledTimes(4);
    } finally {
      await harness.close();
    }
  });

  it('withholds candidate content when its project, record or decision changes during provider access', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const projectId = randomUUID();
      const taskId = randomUUID();
      const batchId = randomUUID();
      const content = 'Synthetic project-only candidate';
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId,
        triggerExecutionId: randomUUID(),
        backend: 'operational',
        scopeType: 'project',
        scopeId: projectId,
        operation: 'memory_write_page',
        requestHash: 'synthetic',
        request: { path: 'candidate.md', body: content },
        status: 'completed',
      });
      const authority = {
        principalId,
        target: { type: 'project', id: projectId },
        batchId,
        policyVersion: 1,
        leaseToken: randomUUID(),
        reassessment: { deletionId: randomUUID(), writeId: write.id },
      };
      let folder = '/synthetic/original';
      let decision: unknown;
      let duringRead: () => Promise<void> = async () => {};
      const assertProject = mock(async (id: string, principal: string) => {
        expect(id).toBe(projectId);
        expect(principal).toBe(principalId);
        return { localFolderPath: folder };
      });
      const callTool = mock(async (request: any) => {
        expect(request.scope).toEqual({ type: 'project', id: projectId });
        expect(request.project.localFolderPath).toBe('/synthetic/original');
        expect(request.args).toEqual({ path: 'candidate.md' });
        await request.beforeCall();
        await duringRead();
        return [{ type: 'text', text: JSON.stringify({ body: content }) }];
      });
      const gateway = { withStoreExclusive: async (_scope: unknown, callback: () => unknown) => callback(), callTool };
      const service = new HistoryReassessmentService(db, {} as any, { assertProject } as any, gateway as any);
      const sources = [{ id: randomUUID() }];
      service.authorizeTask = async () => ({ authority, batch: { sources, reassessmentDecision: decision }, policy: HistoryPolicySchema.parse({}) }) as any;

      duringRead = async () => {
        folder = '/synthetic/replacement';
      };
      await expect(service.readRecord(taskId)).rejects.toThrow('project folder changed');
      folder = '/synthetic/original';
      duringRead = async () => {
        decision = { published: true };
      };
      await expect(service.readRecord(taskId)).rejects.toThrow('record access changed');
      decision = undefined;
      duringRead = async () => {
        await db.getRepository(MemoryCurationWriteEntity).update(write.id, { request: { path: 'candidate.md', body: 'Concurrent update' } });
      };
      await expect(service.readRecord(taskId)).rejects.toThrow('record changed');
      expect(callTool).toHaveBeenCalledTimes(3);
      const [usage] = await db.query('SELECT calls FROM history_curation_read_budget WHERE taskId = ?', [taskId]);
      expect(usage.calls).toBe(3);
    } finally {
      await harness.close();
    }
  });
});

describe('history-reassessment-real-providers', () => {
  it('persists replacement/removal through the real native SQLite store', async () => {
    const workspace = createTempWorkspace('lilka-reassessment-real-');
    const directory = workspace.root;
    const db = await new DataSource({
      type: 'sqlite',
      database: join(directory, 'fixture.sqlite'),
      synchronize: true,
      entities: [CurationBatchEntity, ChronicleEntity, HistorySourceEntity, HistorySettingEntity, HistoryDeletionEntity, MemoryCurationWriteEntity],
    }).initialize();
    const store = new NativeMemoryStoreService(db);
    const projection = new NativeMemoryProjectionService(store);
    projection.root = async (input) => join(directory, input.scope.id, 'memory');
    const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
    const tasks = new Map<string, any>();
    // Only task lookup and principal resolution are fixtures. Authorization,
    // publication, application, finalization, SQLite and providers are real code.
    const taskDb = new Proxy(db, {
      get(target, key) {
        if (key === 'getRepository')
          return (entity: unknown) =>
            entity === TaskEntity
              ? {
                  findOneBy: async ({ id }: { id: string }) => tasks.get(id) ?? null,
                }
              : target.getRepository(entity as any);
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    try {
      for (const backend of [MemoryBackendKind.OPERATIONAL]) {
        const principalId = randomUUID();
        const deviceId = randomUUID();
        const scope = { type: MemoryStoreScopeType.USER, id: principalId };
        const settings = db.getRepository(HistorySettingEntity);
        await settings.save({
          principalId,
          deviceId,
          scopeType: 'user',
          scopeId: principalId,
          policy: HistoryPolicySchema.parse({}),
          rules: [],
          version: 1,
          enabledAfter: new Date(),
        });
        const history = {
          principal: async () => principalId,
          setting: async () => settings.findOneByOrFail({ principalId }),
          expire: async () => 0,
          readSource: async (id: string) => ({
            source: await db.getRepository(HistorySourceEntity).findOneByOrFail({ id }),
            content: { text: 'Synthetic remaining evidence' },
            screenshot: null,
          }),
        } as any;
        const reassessment = new HistoryReassessmentService(taskDb, new CurationBatchService(db), history, gateway);
        let loseMutationResponse = false;
        let mutationCalls = 0;
        const interruptedGateway = new Proxy(gateway, {
          get(target, key) {
            if (key === 'callTool')
              return async (call: any) => {
                const result = await target.callTool(call);
                if (call.access.some((access: string) => access !== 'read')) {
                  mutationCalls++;
                  if (loseMutationResponse) {
                    loseMutationResponse = false;
                    throw new Error('Synthetic lost response after real provider mutation');
                  }
                }
                return result;
              };
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
        const application = new HistoryReassessmentApplicationService(db, reassessment, history, interruptedGateway);
        const sources = db.getRepository(HistorySourceEntity);
        const removed = await sources.save({
          principalId,
          deviceId,
          sourceKey: randomUUID(),
          kind: 'conversation',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(),
          localDate: '2026-09-07',
          textPath: 'fixture-not-read',
          byteSize: 0,
          state: 'deleted',
        });
        const retained = await sources.save({
          principalId,
          deviceId,
          sourceKey: randomUUID(),
          kind: 'conversation',
          policyVersion: 1,
          hash: 'b'.repeat(64),
          observedAt: new Date(),
          localDate: '2026-09-07',
          textPath: 'fixture-not-read',
          byteSize: 0,
          state: 'available',
        });
        await gateway.listTools({ backend, scope, access: ['read', 'write'] });
        const request = {
          path: 'facts/reassessment.md',
          body: 'Original synthetic fact.',
        };
        const operation = 'memory_write_page';
        const initialResult = await gateway.callTool({
          backend,
          scope,
          access: ['write'],
          name: operation,
          args: { ...request, expectedRevision: 0 },
        });
        const audits = db.getRepository(MemoryCurationWriteEntity);
        let current = await audits.save({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          backend,
          scopeType: scope.type,
          scopeId: principalId,
          operation,
          request,
          requestHash: randomUUID(),
          sourceIds: [removed.id, retained.id],
          status: 'completed',
          result: initialResult,
        });
        const movedPath = 'facts/moved-reassessment.md';
        await store.move({ backend, scope }, { path: request.path, toPath: movedPath, expectedRevision: 1 });
        await store.write({ backend, scope }, { path: request.path, body: request.body, expectedRevision: 0 });
        for (const outcome of ['replace', 'remove'] as const) {
          const deletionRepo = db.getRepository(HistoryDeletionEntity);
          const deletion = await deletionRepo.save({
            principalId,
            requestKey: randomUUID(),
            sourceIds: [removed.id],
            chronicleIds: [],
            batchIds: [],
            state: 'provider-pending',
            providerOperations: [
              {
                writeId: current.id,
                backend,
                scopeType: scope.type,
                scopeId: principalId,
                removedSourceIds: [removed.id],
                retainedSourceIds: [retained.id],
                action: 'reassess',
                state: 'pending',
                residuals: 'not-inspected',
              },
            ],
          });
          const input =
            outcome === 'replace'
              ? {
                  outcome,
                  content: 'Reassessed synthetic fact. Ação 🧠|x.',
                  sourceIds: [retained.id],
                  reviewedSourceIds: [retained.id],
                }
              : {
                  outcome,
                  reason: 'Synthetic fixture exercises no supported content',
                  reviewedSourceIds: [retained.id],
                };
          const staged = await new HistoryReassessmentService(db, new CurationBatchService(db), history).enqueue(deletion.id, current.id);
          const batchId = staged.id;
          let taskId = '';
          const modules = {
            get: (token: unknown) => {
              if (token === HistoryReassessmentService) return reassessment;
              if (token === HistoryReassessmentApplicationService) return application;
              if (token === CreateTaskUseCase)
                return {
                  execute: async (created: any) => {
                    taskId = randomUUID();
                    tasks.set(taskId, {
                      ...created,
                      id: taskId,
                      status: 'pending',
                    });
                    expect(created.input).toContain('publish_reassessment_decision');
                    expect(created.triggerExecution.curation.reassessment).toEqual({ deletionId: deletion.id, writeId: current.id });
                    return { task: tasks.get(taskId) };
                  },
                };
              if (token === ExecuteTaskUseCase)
                return {
                  execute: async (id: string) => {
                    tasks.get(id).status = 'running';
                    if (!(await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).reassessmentDecision) {
                      const candidate = await reassessment.readRecord(id);
                      expect(candidate.role).toBe('candidate-not-evidence');
                      expect(candidate.content).toBe((current.request!.body ?? current.request!.content) as string);
                      expect(candidate.nextOffset).toBeNull();
                    }
                    await reassessment.publishDecision(id, input);
                    tasks.get(id).status = 'completed';
                  },
                };
              throw new Error(`Unexpected executor dependency: ${String(token)}`);
            },
          };
          const runner = new HistoryCurationService(
            taskDb,
            history,
            new CurationBatchService(db),
            modules as any,
            {
              collect: async () => {
                throw new Error('Reassessment must not collect fresh sources');
              },
            } as any,
          );
          runner.validateAgency = async () => {}; // Model execution is a fixture, not runtime model validation.
          const plan = reassessmentProviderOperation(current, input);
          try {
            mutationCalls = 0;
            loseMutationResponse = true;
            expect(await runner.runReassessment(batchId)).toEqual({
              processed: 0,
            });
            const interrupted = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
            expect(interrupted.state).toBe('partial');
            expect(interrupted.reassessmentApplication?.state).toBe('unknown');
            const previousTaskId = taskId;
            expect(mutationCalls).toBe(1);
            // Lose both live provider transport and SQLite connection before retry.
            // Task execution remains a fixture; the unknown intent and decision
            // must survive in the real database and provider store, not a cache.
            await gateway.disconnect((await gateway.status({ backend, scope })).processKey);
            expect((await gateway.status({ backend, scope })).status).toBe('ready');
            await db.destroy();
            await db.initialize();
            const recovered = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
            expect(recovered.reassessmentDecision).toEqual(interrupted.reassessmentDecision);
            expect(recovered.reassessmentApplication).toEqual(interrupted.reassessmentApplication);
            const retry = await new HistoryReassessmentService(db, new CurationBatchService(db), history).enqueue(deletion.id, current.id, {
              resumeInterrupted: true,
            });
            expect(retry.id).toBe(batchId);
            expect(retry.reassessmentDecision).toEqual(interrupted.reassessmentDecision);
            expect(await runner.runReassessment(batchId)).toEqual({
              processed: 1,
            });
            expect(taskId).not.toBe(previousTaskId);
            expect(mutationCalls).toBe(1);
            await expect(reassessment.authorizeTask(previousTaskId, 'application')).rejects.toThrow('lease');
          } finally {
            await runner.onModuleDestroy();
          }
          const finalized = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
          expect(finalized.state).toBe('completed');
          expect(finalized.reassessmentApplication?.finalizedAt).toBeDefined();
          expect((await audits.findOneByOrFail({ id: current.id })).supersededByBatchId).toBe(batchId);
          const deletionAfter = await deletionRepo.findOneByOrFail({
            id: deletion.id,
          });
          expect(deletionAfter.providerOperations[0]!.state).toBe(outcome === 'replace' ? 'reassessed' : 'logical-removed');
          expect(deletionAfter.providerOperations[0]!.residuals).toBe('not-inspected');
          expect(deletionAfter.state).toBe('provider-pending');
          let result: unknown;
          let error: unknown;
          try {
            result = await gateway.callTool({
              backend,
              scope,
              access: ['read'],
              ...plan.read,
            });
          } catch (failure) {
            error = failure;
          }
          expect(reassessmentProviderState(plan, result, error)).toBe('desired');
          expect((await store.read({ backend, scope }, request.path))?.body).toBe(request.body);
          expect((await store.read({ backend, scope }, movedPath))?.body ?? null).toBe(outcome === 'replace' ? plan.desired : null);
          const active = await audits.findBy({
            backend,
            scopeId: principalId,
            supersededByBatchId: IsNull(),
          });
          expect(active.length).toBe(outcome === 'replace' ? 1 : 0);
          if (outcome === 'replace') {
            current = active[0]!;
            expect(current.sourceIds).toEqual([retained.id]);
          }
          tasks.get(taskId).status = 'completed';
          await expect(application.apply(taskId, true)).rejects.toThrow('lease');
        }
      }
    } finally {
      await db.destroy();
      workspace.cleanup();
    }
  });
});

describe('history-scheduled-reassessment', () => {
  it('reaches an authorized batch beyond obsolete grants without replaying them or mutating queue state', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const setting = await harness.seedSetting({
        principalId,
        scopeType: 'user',
        scopeId: principalId,
        deviceId: randomUUID(),
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 2,
        enabledAfter: new Date(),
      });
      const repo = db.getRepository(CurationBatchEntity);
      const make = (index: number, current: boolean) => {
        const id = randomUUID();
        const batchKey = `scheduled-fixture-${index}`;
        return repo.create({
          id,
          batchKey,
          purpose: 'memory',
          state: 'pending',
          createdAt: new Date(index * 1000),
          sources: [],
          authority: {
            principalId,
            batchId: id,
            policyVersion: 2,
            capturePolicyVersion: 2,
            target: { type: MemoryStoreScopeType.USER, id: principalId },
            reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
          },
          reassessmentResumeConsent: {
            version: 1,
            principalId,
            batchId: id,
            batchKey,
            policyVersion: current ? 2 : 1,
            capturePolicyVersion: 2,
            authorizedAt: new Date().toISOString(),
          },
        });
      };
      const old = Array.from({ length: 150 }, (_, i) => make(i, false));
      const eligible = make(151, true);
      await repo.save([...old, eligible]);
      expect((await scheduledReassessment(db, setting, setting))?.id).toBe(eligible.id);
      expect(await repo.countBy({ state: 'pending' })).toBe(151);
      expect((await repo.findOneByOrFail({ id: old[0]!.id })).reassessmentResumeConsent?.policyVersion).toBe(1);
      // A second stale prefix has valid grants but depends on disabled capture.
      for (const batch of old) {
        batch.reassessmentResumeConsent!.policyVersion = 2;
        batch.sources = [{ id: randomUUID(), kind: 'computer-history', hash: 'a'.repeat(64), observedAt: new Date().toISOString(), localDate: '2026-09-08' }];
        batch.authority.deviceId = randomUUID();
      }
      await repo.save(old);
      expect((await scheduledReassessment(db, setting, setting))?.id).toBe(eligible.id);
      setting.policy.enabled = true;
      expect((await scheduledReassessment(db, setting, setting))?.id).toBe(eligible.id);
      await repo.update(eligible.id, { state: 'unknown' });
      expect(await scheduledReassessment(db, setting, setting)).toBeNull();
    } finally {
      await harness.close();
    }
  });
});

describe('history-recovery', () => {
  it('does not reconcile project history after its configured folder moved', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const root = harness.workspace.root;
      const previous = join(root, 'previous');
      const current = join(root, 'current');
      await mkdir(previous);
      await mkdir(current);
      const path = join(previous, 'document.txt');
      await writeFile(path, 'synthetic');
      const principalId = harness.getPrincipal();
      const projectId = randomUUID();
      const batchId = randomUUID();
      const source = await harness.seedSource({
        principalId,
        projectId,
        deviceId: randomUUID(),
        sourceKey: randomUUID(),
        kind: 'computer-history',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-08',
        textPath: 'synthetic',
        byteSize: 0,
        state: 'available',
      });
      await db.getRepository(CurationBatchEntity).save({
        id: batchId,
        batchKey: batchId,
        purpose: 'memory',
        authority: { principalId, target: { type: 'project', id: projectId }, batchId, policyVersion: 1, capturePolicyVersion: 1 },
        sources: [{ id: source.id, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
        state: 'unknown',
      });
      const callTool = mock(async () => {
        throw new Error('Must not access provider');
      });
      const service = new HistoryRecoveryService(
        db,
        {
          principal: async () => principalId,
          assertProject: async () => ({ id: projectId, localFolderPath: current }),
          setting: async () => ({ version: 1, policy: { enabled: true }, rules: [{ projectId, kind: 'folder', value: previous, authorized: true }] }),
          readSource: async () => ({ source, content: { canonicalPath: path } }),
        } as any,
        { callTool } as any,
      );
      await expect(service.retry(batchId)).rejects.toThrow('attribution revoked');
      expect(callTool).not.toHaveBeenCalled();
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).state).toBe('unknown');
    } finally {
      await harness.close();
    }
  });

  it('reconciles uncertain writes without replaying them and rechecks consent after provider reads', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      let currentPrincipal = principalId;
      const setting = { version: 1, chroniclesEnabled: true, policy: { enabled: true } };
      const batchId = randomUUID();
      const batches = db.getRepository(CurationBatchEntity);
      const writes = db.getRepository(MemoryCurationWriteEntity);
      await batches.save({
        id: batchId,
        batchKey: batchId,
        purpose: 'memory',
        authority: { principalId, target: { type: 'user', id: principalId }, batchId, policyVersion: 1 },
        sources: [],
        state: 'unknown',
        attempts: 1,
      });
      const write = await writes.save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: 'operational',
        scopeType: 'user',
        scopeId: principalId,
        batchId,
        operation: 'memory_write_page',
        requestHash: 'test',
        operationKey: 'test',
        request: { path: 'test', body: 'exact evidence' },
        sourceIds: [],
        status: 'unknown',
      });
      let body = 'prefix exact evidence suffix';
      let switchAccount = false;
      const callTool = mock(async () => {
        if (switchAccount) currentPrincipal = randomUUID();
        return [{ type: 'text', text: JSON.stringify({ body }) }];
      });
      const service = new HistoryRecoveryService(db, { principal: async () => currentPrincipal, setting: async () => setting } as any, { callTool } as any);
      const originalAuthority = (await batches.findOneByOrFail({ id: batchId })).authority;
      await batches.update(batchId, { authority: { ...originalAuthority, target: { type: 'user' as any, id: randomUUID() } } });
      await expect(service.retry(batchId)).rejects.toThrow('responsible principal');
      expect(callTool).not.toHaveBeenCalled();
      await batches.update(batchId, { authority: originalAuthority });
      await writes.update(write.id, { scopeId: randomUUID() });
      await expect(service.retry(batchId)).rejects.toThrow('write scope');
      expect(callTool).not.toHaveBeenCalled();
      await writes.update(write.id, { scopeId: principalId, backend: 'investigative' });
      await expect(service.retry(batchId)).rejects.toThrow('Provider reconciliation');
      expect(callTool).not.toHaveBeenCalled();
      await writes.update(write.id, { backend: 'operational' });
      await expect(service.retry(batchId)).rejects.toThrow('does not prove');
      expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
      body = 'exact evidence';
      switchAccount = true;
      await expect(service.retry(batchId)).rejects.toThrow('principal changed');
      expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('unknown');
      currentPrincipal = principalId;
      switchAccount = false;
      await service.retry(batchId);
      expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('completed');
      expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('pending');
      expect(callTool.mock.calls.every(([input]: any) => input.name === 'memory_read_page' && input.access.join() === 'read')).toBe(true);
      await batches.update(batchId, { state: 'unknown' });
      setting.version = 2;
      await expect(service.retry(batchId)).rejects.toThrow('Policy changed');
      expect(callTool).toHaveBeenCalledTimes(3);
      setting.version = 1;
      await writes.update(write.id, { status: 'unknown' });
      callTool.mockImplementationOnce(async () => {
        throw new Error('private-screen-secret');
      });
      await expect(service.retry(batchId)).rejects.toThrow('Private provider reconciliation failed');
      expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
      const source = await harness.seedSource({
        principalId,
        deviceId: randomUUID(),
        sourceKey: randomUUID(),
        kind: 'conversation',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'unused',
        byteSize: 0,
        state: 'available',
      });
      const chronicleBatchId = randomUUID();
      const reference = {
        id: source.id,
        kind: 'conversation' as const,
        hash: source.hash,
        observedAt: source.observedAt.toISOString(),
        localDate: source.localDate,
      };
      await batches.save({
        id: chronicleBatchId,
        batchKey: chronicleBatchId,
        purpose: 'chronicle',
        authority: { principalId, target: { type: 'user', id: principalId }, batchId: chronicleBatchId, policyVersion: 1 },
        sources: [reference],
        state: 'unknown',
      });
      expect((await service.retry(chronicleBatchId)).reconciled).toBe(false);
      await batches.update(chronicleBatchId, { state: 'unknown' });
      await db.getRepository(ChronicleEntity).save({
        scopeType: 'user' as any,
        scopeId: principalId,
        localDate: source.localDate,
        revision: 1,
        summary: 'Published before interruption',
        sources: [reference],
        batchId: chronicleBatchId,
        taskId: randomUUID(),
        agencyVersion: 'test',
        promptVersion: 'test',
      });
      expect((await service.retry(chronicleBatchId)).reconciled).toBe(true);
      expect((await batches.findOneByOrFail({ id: chronicleBatchId })).errorCode).toBe('PUBLICATION_RECONCILED_AFTER_INTERRUPTION');
      expect(callTool).toHaveBeenCalledTimes(4);
      let providerRead = false;
      let callbackType = '';
      callTool.mockImplementationOnce(async (input: any) => {
        // The request has entered the gateway queue; ownership changes before
        // its turn. No evidence may be read under the earlier check.
        currentPrincipal = randomUUID();
        callbackType = typeof input.beforeCall;
        await input.beforeCall();
        providerRead = true;
        return [{ type: 'text', text: JSON.stringify({ body: 'exact evidence' }) }];
      });
      await expect(service.retry(batchId)).rejects.toThrow('Private provider reconciliation failed');
      expect(callbackType).toBe('function');
      expect(providerRead).toBe(false);
      expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
      currentPrincipal = principalId;
      await batches.update(batchId, { sources: [reference] });
      callTool.mockImplementationOnce(async () => {
        // Retention may run while the provider is answering. Its successful
        // response must not revive authorization for evidence that has expired.
        await db.getRepository(HistorySourceEntity).update(source.id, { state: 'expired' });
        return [{ type: 'text', text: JSON.stringify({ body: 'exact evidence' }) }];
      });
      await expect(service.retry(batchId)).rejects.toThrow('evidence is no longer available');
      expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
      expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('unknown');
      const callsAfterExpiry = callTool.mock.calls.length;
      await expect(service.retry(batchId)).rejects.toThrow('evidence is no longer available');
      expect(callTool.mock.calls.length).toBe(callsAfterExpiry);
    } finally {
      await harness.close();
    }
  });
});
