import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryCandidateService, redactDeletedMemoryCandidates } from '@/server/lilka/memories/domain/services/memory-candidate.service';
import { MemoryCandidateWorker } from '@/server/lilka/memories/domain/services/memory-candidate-worker.service';
import { MemoryDomainService } from '@/server/lilka/memories/domain/services/memory-domain.service';
import { MemoryEnginePipelineService } from '@/server/lilka/memories/domain/services/memory-engine-pipeline.service';
import { MemoryEngineRetrievalService } from '@/server/lilka/memories/domain/services/memory-engine-retrieval.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('resumes a persisted candidate after restart, deduplicates events, audits claims and refuses deleted sources', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-engine-pipeline-'));
  const entities = [UserSettingsEntity, HistorySourceEntity, HistorySettingEntity, CurationBatchEntity, MemoryCurationWriteEntity];
  let db = await new DataSource({ type: 'sqlite', database: join(root, 'test.sqlite'), entities, synchronize: true }).initialize();
  try {
    const principal = randomUUID(),
      sourceId = randomUUID(),
      taskId = randomUUID();
    await db.getRepository(UserSettingsEntity).save({ id: principal });
    await db.getRepository(HistorySettingEntity).save({
      principalId: principal,
      scopeType: 'user',
      scopeId: principal,
      deviceId: randomUUID(),
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 1,
      enabledAfter: new Date(),
    });
    await db.getRepository(HistorySourceEntity).save({
      id: sourceId,
      principalId: principal,
      deviceId: randomUUID(),
      sourceKey: 'synthetic-event',
      kind: 'conversation',
      policyVersion: 1,
      hash: 'a'.repeat(64),
      observedAt: new Date(),
      localDate: '2026-10-05',
      textPath: 'unused',
      byteSize: 0,
      state: 'available',
    });
    const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: principal } };
    let engines = new MemoryEngineStoreService(db);
    const run = await engines.beginRun(input, {
      originKey: 'event:1',
      originRunId: randomUUID(),
      principalId: principal,
      sourceIds: [sourceId],
      kind: 'extraction',
    });
    let batchId = randomUUID();
    const leaseToken = randomUUID();
    let authority = { principalId: principal, target: input.scope, batchId, policyVersion: 1, leaseToken, engineRunId: run.id };
    await db.getRepository(CurationBatchEntity).save({
      id: batchId,
      batchKey: randomUUID(),
      purpose: 'memory',
      authority,
      sources: [{ id: sourceId, kind: 'conversation', hash: 'a'.repeat(64), observedAt: new Date().toISOString(), localDate: '2026-10-05' }],
      state: 'running',
      leaseToken,
      leaseUntil: new Date(Date.now() + 600000),
    });
    const sources = { authorize: async () => ({ authority, batch: await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId }) }) } as any;
    let domains = new MemoryDomainService(db),
      candidates = new MemoryCandidateService(db, sources, domains, engines);
    const submission = {
      kind: 'preference',
      knowledgeScope: 'personal',
      title: 'Review preference',
      claims: [{ text: 'Use concrete verification.', sourceIds: [sourceId], basis: 'user-declaration' }],
      reason: 'Reusable preference',
      skillIds: [],
      operation: { type: 'create', path: 'preferences/review.md', body: 'Use concrete verification.' },
    };
    const first = await candidates.publish(taskId, [submission]);
    const replay = await candidates.publish(taskId, [submission]);
    expect(replay.candidates).toEqual(first.candidates);
    expect((await candidates.list(input)).total).toBe(1);
    await db.destroy();
    db = await new DataSource({ type: 'sqlite', database: join(root, 'test.sqlite'), entities, synchronize: false }).initialize();
    engines = new MemoryEngineStoreService(db);
    domains = new MemoryDomainService(db);
    candidates = new MemoryCandidateService(db, sources, domains, engines);
    const task = { id: taskId, triggerExecution: { id: randomUUID(), curation: authority } };
    const taskDb = new Proxy(db, {
      get(target, key) {
        if (key === 'getRepository')
          return (entity: unknown) => (entity === TaskEntity ? { findOneBy: async () => task } : target.getRepository(entity as any));
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const store = new NativeMemoryStoreService(db),
      gateway = { withStoreExclusive: async (_input: unknown, work: () => Promise<unknown>) => work() } as any;
    const pipeline = new MemoryEnginePipelineService(taskDb, candidates, engines, domains, store, gateway, {} as any);
    const worker = new MemoryCandidateWorker(candidates, { principal: async () => principal } as any, pipeline);
    // Fail the outbox publication inside SQLite: record, audit and candidate
    // completion must roll back together, then resume the same candidate.
    await store.initialize();
    await db.query(
      "CREATE TRIGGER fail_engine_outbox BEFORE INSERT ON native_memory_outbox BEGIN SELECT RAISE(ABORT, 'injected publication interruption'); END",
    );
    await worker.tick();
    expect(await store.read(input, 'preferences/review.md')).toBeNull();
    expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(0);
    const interrupted = await candidates.get(input, first.candidates[0]!.id);
    expect(interrupted?.state).toBe('pending');
    expect(interrupted?.result?.reason).toBe('retryable-runtime-failure');
    await db.query('DROP TRIGGER fail_engine_outbox');
    await candidates.transition(input, interrupted!.id, interrupted!.revision, 'pending', null);
    await Promise.all([worker.tick(), worker.tick()]);
    await worker.tick();
    expect((await candidates.get(input, first.candidates[0]!.id))?.state).toBe('consolidated');
    expect((await store.read(input, 'preferences/review.md'))?.metadata?.claims[0]?.sourceIds).toEqual([sourceId]);
    expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(1);
    const retrieval = new MemoryEngineRetrievalService(engines, store, domains);
    expect((await retrieval.retrieve(input, { query: 'verification' })).records.length).toBe(1);
    await expect(retrieval.retrieve({ ...input, scope: { ...input.scope, id: randomUUID() } }, { query: 'verification' })).rejects.toThrow(
      'Active memory account changed',
    );
    const nextExtraction = async (originKey: string) => {
      const nextRun = await engines.beginRun(input, {
        originKey,
        originRunId: randomUUID(),
        principalId: principal,
        sourceIds: [sourceId],
        kind: 'extraction',
      });
      const previousBatch = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
      batchId = randomUUID();
      authority = { ...authority, batchId, engineRunId: nextRun.id };
      await db.getRepository(CurationBatchEntity).save({ ...previousBatch, id: batchId, batchKey: randomUUID(), authority });
    };
    await nextExtraction('event:2');
    const observed = (await store.read(input, 'preferences/review.md'))!;
    const correction = {
      ...submission,
      kind: 'correction',
      claims: [{ ...submission.claims[0], text: 'Use reproducible verification.' }],
      operation: { type: 'replace', recordId: observed.id, expectedRevision: observed.revision + 1, body: 'Use reproducible verification.' },
    };
    const review = (await candidates.publish(taskId, [correction])).candidates[0]!;
    await worker.tick();
    const conflict = (await candidates.get(input, review.id))!;
    expect(conflict.state).toBe('awaiting-resolution');
    expect((await store.read(input, observed.path))?.body).toBe(observed.body);
    await expect(candidates.resolve(input, { id: conflict.id, expectedRevision: conflict.revision - 1, resolution: 'retry' })).rejects.toThrow(
      'revision changed',
    );
    await candidates.resolve(input, {
      id: conflict.id,
      expectedRevision: conflict.revision,
      resolution: 'retry',
      revisedInput: { ...correction, operation: { ...correction.operation, expectedRevision: observed.revision } },
    });
    await worker.tick();
    expect((await candidates.get(input, review.id))?.state).toBe('consolidated');
    expect((await store.read(input, observed.path))?.body).toBe('Use reproducible verification.');
    expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(2);
    await nextExtraction('event:3');
    const invalid = { ...submission, operation: { type: 'create', path: 'preferences/removed.md', body: 'Use concrete verification.' } };
    const removed = await candidates.publish(taskId, [invalid]);
    await runSerializedTransaction(db, async (manager) => {
      await manager.getRepository(HistorySourceEntity).update(sourceId, { state: 'deleted' });
      await redactDeletedMemoryCandidates(manager, principal, [sourceId]);
    });
    await worker.tick();
    expect((await candidates.get(input, removed.candidates[0]!.id))?.input).toBeNull();
    expect(await store.read(input, 'preferences/removed.md')).toBeNull();
    await expect(candidates.publish(taskId, [invalid])).rejects.toThrow('Evidence changed');
    expect((await candidates.get(input, first.candidates[0]!.id))?.state).toBe('discarded');
    await worker.onModuleDestroy();
  } finally {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
