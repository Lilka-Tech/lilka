import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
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
import { HistoryReassessmentService } from '@/server/lilka/memories/domain/services/history-reassessment.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';

function reassessmentService(db: DataSource, history: HistoryService) {
  return new HistoryReassessmentService(db, new CurationBatchService(db), history);
}

it('prepares owned metadata and stages authorized evidence without starting agency work', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistoryDeletionEntity, HistorySourceEntity, MemoryCurationWriteEntity, HistorySettingEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    const owner = randomUUID();
    let principal = owner;
    const settings = db.getRepository(HistorySettingEntity);
    await settings.save(
      settings.create({
        principalId: owner,
        scopeType: 'user',
        scopeId: owner,
        deviceId: randomUUID(),
        policy: HistoryPolicySchema.parse({ maxReadCalls: 1 }),
        rules: [],
        version: 1,
        enabledAfter: new Date(),
      }),
    );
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
    const evidence = await sources.save(
      sources.create({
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
      }),
    );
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
    await expect(taskAccess.publishDecision(taskFixture.id, { outcome: 'remove', reason: 'No useful fact', reviewedSourceIds: [evidence.id] })).rejects.toThrow(
      'cannot be overwritten',
    );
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
    await db.destroy();
  }
});
