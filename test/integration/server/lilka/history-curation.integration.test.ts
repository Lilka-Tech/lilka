import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { ChroniclePublicationService } from '@/server/lilka/memories/domain/services/chronicle-publication.service';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import { HistorySchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-schema-migration.seed';

it('migrates idempotently, deduplicates batches and refuses stale workers after recovery', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ChronicleEntity, CurationBatchEntity], synchronize: false }).initialize();
  try {
    const migration = new HistorySchemaMigrationSeed(db);
    await migration.runPostListenBootstrap();
    await migration.runPostListenBootstrap();
    expect((await db.query('SELECT * FROM lilka_schema_migration')).length).toBe(6);
    const service = new CurationBatchService(db);
    const principalId = randomUUID();
    const input = {
      authority: { principalId, target: { type: MemoryStoreScopeType.USER, id: principalId }, policyVersion: 1 },
      purpose: 'memory' as const,
      sources: [{ id: randomUUID(), kind: 'computer-history' as const, hash: 'a'.repeat(64), observedAt: '2026-09-07T12:00:00Z', localDate: '2026-09-07' }],
    };
    const batch = await service.enqueue(input);
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).reassessmentResumeConsent).toBeNull();
    expect((await service.enqueue(input)).id).toBe(batch.id);
    const countBeforeRollback = await db.getRepository(CurationBatchEntity).count();
    await expect(
      db.transaction(async (manager) => {
        await service.enqueue({ ...input, sources: [{ ...input.sources[0]!, id: randomUUID() }] }, manager);
        throw new Error('rollback fixture');
      }),
    ).rejects.toThrow('rollback fixture');
    expect(await db.getRepository(CurationBatchEntity).count()).toBe(countBeforeRollback);
    const reassessment = { deletionId: randomUUID(), writeId: randomUUID() };
    const targeted = await service.enqueue({ ...input, authority: { ...input.authority, reassessment } });
    expect(targeted.id).not.toBe(batch.id);
    expect((await service.enqueue({ ...input, authority: { ...input.authority, reassessment } })).id).toBe(targeted.id);
    expect((await service.enqueue({ ...input, authority: { ...input.authority, reassessment: { ...reassessment, writeId: randomUUID() } } })).id).not.toBe(
      targeted.id,
    );
    await expect(service.enqueue({ ...input, purpose: 'chronicle', authority: { ...input.authority, reassessment } })).rejects.toThrow('memory purpose');
    await expect(service.claim(targeted.id, principalId)).rejects.toThrow('not ready');
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: targeted.id })).attempts).toBe(0);
    expect(await service.claim(batch.id, randomUUID())).toBeNull();
    const now = new Date('2026-09-07T12:00:00Z');
    const bindings = [{ stepId: randomUUID(), agencyId: randomUUID(), stage: 'classify' as const }];
    await expect(service.claim(batch.id, principalId, now, [bindings[0]!, bindings[0]!])).rejects.toThrow('Duplicate curation stage');
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe('pending');
    const claimed = await service.claim(batch.id, principalId, now, bindings);
    expect(claimed?.authority.stageBindings).toEqual(bindings);
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).authority.stageBindings).toEqual(bindings);
    (bindings[0] as any).stage = 'operational';
    expect(claimed?.authority.stageBindings?.[0]?.stage).toBe('classify');
    expect(claimed?.attempts).toBe(1);
    expect(claimed?.authority.leaseToken).toBe(claimed?.leaseToken);
    expect(await service.claim(batch.id, principalId, now)).toBeNull();
    expect(await service.recoverExpired(new Date(now.getTime() + 300_001))).toBe(1);
    await expect(service.finish(batch.id, claimed!.leaseToken!, 'completed')).rejects.toThrow('lease');
    expect(await service.claim(batch.id, principalId)).toBeNull();
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe('unknown');
    // Reconciliation releases the batch; the next claim must rotate task authority.
    await db.getRepository(CurationBatchEntity).update(batch.id, { state: 'pending' });
    const retryClaim = await service.claim(batch.id, principalId, now);
    expect(retryClaim?.authority.stageBindings).toBeUndefined();
    expect(retryClaim?.authority.leaseToken).not.toBe(claimed?.authority.leaseToken);
    await expect(service.finish(batch.id, claimed!.leaseToken!, 'completed', now)).rejects.toThrow('lease');
    expect(await service.finish(batch.id, retryClaim!.leaseToken!, 'completed', now)).toBe('completed');
    const readBatch = await service.enqueue({ ...input, sources: [{ ...input.sources[0]!, id: randomUUID() }] });
    const readLease = await service.claim(readBatch.id, principalId, now);
    const failureRecorder = new CurationSourceAccessService(db, {} as any, {} as any);
    failureRecorder.authorize = async () => ({ batch: readLease }) as any;
    await failureRecorder.recordProviderReadFailure('fixture');
    expect(await service.finish(readBatch.id, readLease!.leaseToken!, 'completed', now)).toBe('partial');
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: readBatch.id })).errorCode).toBe('CURATION_PROVIDER_READ_FAILED');
    await db.getRepository(CurationBatchEntity).update(readBatch.id, { state: 'pending' });
    const nextReadLease = await service.claim(readBatch.id, principalId, now);
    expect(nextReadLease!.errorCode).toBeNull();
    // A late callback from the prior attempt cannot poison the new lease.
    await failureRecorder.recordProviderReadFailure('fixture');
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: readBatch.id })).errorCode).toBeNull();
    failureRecorder.authorize = async () => ({ batch: nextReadLease }) as any;
    await failureRecorder.recordProviderReadFailure('fixture');
    await service.recoverExpired(new Date(now.getTime() + 300_001));
    const failedReadRecovery = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: readBatch.id });
    expect(failedReadRecovery.state).toBe('unknown');
    expect(failedReadRecovery.errorCode).toBe('CURATION_PROVIDER_READ_FAILED');
    // Release this fixture's store so unrelated scenarios below can run.
    await db.getRepository(CurationBatchEntity).update(readBatch.id, { state: 'partial' });
    const budgetBatch = await service.enqueue({ ...input, sources: [{ ...input.sources[0]!, id: randomUUID() }] });
    const budgetLease = await service.claim(budgetBatch.id, principalId, now);
    await db.getRepository(CurationBatchEntity).update(budgetBatch.id, { errorCode: 'CURATION_READ_BUDGET_EXHAUSTED' });
    await service.finish(budgetBatch.id, budgetLease!.leaseToken!, 'partial', now);
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: budgetBatch.id })).errorCode).toBe('CURATION_READ_BUDGET_EXHAUSTED');
    await db.getRepository(CurationBatchEntity).update(budgetBatch.id, { state: 'pending' });
    const interruptedBudget = await service.claim(budgetBatch.id, principalId, now);
    expect(interruptedBudget).not.toBeNull();
    expect(interruptedBudget!.errorCode).toBeNull();
    await db.getRepository(CurationBatchEntity).update(budgetBatch.id, { errorCode: 'CURATION_READ_BUDGET_EXHAUSTED' });
    await service.recoverExpired(new Date(now.getTime() + 300_001));
    const recoveredBudget = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: budgetBatch.id });
    expect(recoveredBudget.state).toBe('unknown');
    expect(recoveredBudget.errorCode).toBe('CURATION_READ_BUDGET_EXHAUSTED');
    const chronicleBatch = await service.enqueue({
      ...input,
      authority: { ...input.authority, target: { type: MemoryStoreScopeType.PROJECT, id: randomUUID() } },
      purpose: 'chronicle',
    });
    const chronicleLease = await service.claim(chronicleBatch.id, principalId, now);
    const publication = new ChroniclePublicationService(db);
    const publishInput = {
      batchId: chronicleBatch.id,
      leaseToken: chronicleLease!.leaseToken!,
      principalId,
      taskId: randomUUID(),
      agencyVersion: '1',
      promptVersion: '1',
      localDate: '2026-09-07',
      summary: 'Observed evidence',
      sourceIds: [input.sources[0]!.id],
    };
    await expect(publication.publish({ ...publishInput, sourceIds: [randomUUID()] }, now)).rejects.toThrow('outside');
    await expect(
      publication.publish({ ...publishInput, entries: [{ kind: 'decision', text: 'Unsupported decision', sourceIds: [randomUUID()] }] }, now),
    ).rejects.toThrow('outside');
    const chronicle = await publication.publish(publishInput, now);
    expect(chronicle.revision).toBe(1);
    expect((await publication.publish(publishInput, now)).id).toBe(chronicle.id);
    await expect(publication.publish({ ...publishInput, summary: 'Replaced' }, now)).rejects.toThrow('overwritten');
    await service.finish(chronicleBatch.id, chronicleLease!.leaseToken!, 'completed', now);
    const lateSource = { ...input.sources[0]!, id: randomUUID(), hash: 'b'.repeat(64) };
    const lateBatch = await service.enqueue({ authority: chronicleBatch.authority, purpose: 'chronicle', sources: [lateSource] });
    const lateLease = await service.claim(lateBatch.id, principalId, now);
    const entries = [
      { kind: 'decision' as const, text: 'A supported late decision', sourceIds: [lateSource.id] },
      { kind: 'event' as const, text: 'Previously observed event', sourceIds: [input.sources[0]!.id] },
    ];
    const lateInput = {
      ...publishInput,
      entries,
      batchId: lateBatch.id,
      leaseToken: lateLease!.leaseToken!,
      sourceIds: [lateSource.id],
      summary: 'Observed evidence and a late decision',
    };
    await expect(publication.publish(lateInput, now)).rejects.toThrow('revision changed');
    const revised = await publication.publish({ ...lateInput, baseRevision: 1 }, now);
    expect(revised.revision).toBe(2);
    expect(revised.entries).toEqual(entries);
    await expect(publication.publish({ ...lateInput, entries: [], baseRevision: 1 }, now)).rejects.toThrow('overwritten');
    expect(revised.sources.map((source) => source.id)).toEqual([input.sources[0]!.id, lateSource.id]);
    expect((await publication.publish({ ...lateInput, baseRevision: 1 }, now)).id).toBe(revised.id);
    expect((await db.getRepository(ChronicleEntity).findOneByOrFail({ id: chronicle.id })).summary).toBe('Observed evidence');
    await service.finish(lateBatch.id, lateLease!.leaseToken!, 'partial', now);
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: lateBatch.id })).errorCode).toBe('CURATION_INCOMPLETE');
    // Exercise the bounded projection independently of task authorization,
    // which is covered by the scope/lease tests rather than this reader fixture.
    await db.getRepository(ChronicleEntity).update(revised.id, { summary: 'S'.repeat(17000) });
    const reader = new CurationSourceAccessService(db, {} as any, publication);
    let authorizations = 0;
    reader.authorize = async () => {
      authorizations++;
      return { authority: lateBatch.authority, batch: lateBatch, policy: HistoryPolicySchema.parse({}) } as any;
    };
    let offset = 0;
    let assembled = '';
    let pages = 0;
    for (;;) {
      const page = await reader.readPreviousChronicle('fixture', '2026-09-07', offset);
      expect(page.summary.length).toBeLessThanOrEqual(16000);
      assembled += page.summary;
      pages++;
      if (page.nextOffset === null) break;
      offset = page.nextOffset;
    }
    expect(JSON.parse(assembled)).toEqual({ summary: 'S'.repeat(17000), entries });
    expect(authorizations).toBe(pages * 3);
    authorizations = 0;
    reader.authorize = async () => {
      if (++authorizations === 2) await db.getRepository(ChronicleEntity).delete(revised.id);
      return { authority: lateBatch.authority, batch: lateBatch, policy: HistoryPolicySchema.parse({}) } as any;
    };
    await expect(reader.readPreviousChronicle('fixture', '2026-09-07')).rejects.toThrow('Chronicle changed during read');
  } finally {
    await db.destroy();
  }
});
