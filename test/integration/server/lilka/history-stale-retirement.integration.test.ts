import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { pendingCurationSources } from '@/server/lilka/memories/domain/services/curation-pending-sources';
import { HistoryRecoveryService } from '@/server/lilka/memories/domain/services/history-recovery.service';
import { retireStaleUnwrittenCuration } from '@/server/lilka/memories/domain/services/retire-stale-curation';

it('retires only quiescent stale batches without provider intentions, preserving authority and publications', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [CurationBatchEntity, HistorySettingEntity, MemoryCurationWriteEntity, ChronicleEntity, HistorySourceEntity],
  }).initialize();
  try {
    await db.query('CREATE TABLE task_entity (id text, status text, executionRunnerId text, projectId text, userProfileId text, triggerExecution text)');
    const principal = randomUUID(),
      id = randomUUID(),
      taskId = randomUUID();
    const authority = { principalId: principal, target: { type: 'user' as const, id: principal }, batchId: id, policyVersion: 1 };
    const repo = db.getRepository(CurationBatchEntity);
    const batch = await repo.save(repo.create({ id, batchKey: id, purpose: 'chronicle', authority, sources: [], state: 'unknown', attempts: 1 }));
    const setting = await db.getRepository(HistorySettingEntity).save({
      principalId: principal,
      scopeType: 'user',
      scopeId: principal,
      deviceId: randomUUID(),
      version: 2,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      enabledAfter: new Date('2026-01-01'),
    });
    const oldSource = await db.getRepository(HistorySourceEntity).save({
      principalId: principal,
      deviceId: setting.deviceId,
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
    const oldReference = {
      id: oldSource.id,
      kind: oldSource.kind,
      hash: oldSource.hash,
      observedAt: oldSource.observedAt.toISOString(),
      localDate: oldSource.localDate,
    };
    batch.sources = [oldReference];
    await repo.update(id, { sources: batch.sources });
    const freshSource = await db
      .getRepository(HistorySourceEntity)
      .save({ ...oldSource, id: randomUUID(), sourceKey: randomUUID(), hash: 'b'.repeat(64), policyVersion: 2 });
    const queue = new CurationBatchService(db);
    const freshBatch = await queue.enqueue({
      purpose: 'chronicle',
      authority: { ...authority, policyVersion: 2 },
      sources: [{ ...oldReference, id: freshSource.id, hash: freshSource.hash }],
    });
    expect(await queue.claim(freshBatch.id, principal)).toBeNull();
    let checks = 0;
    const owner = async () => {
      checks++;
    };
    expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
    await db.query('INSERT INTO task_entity VALUES (?, ?, ?, NULL, ?, ?)', [taskId, 'running', 'runner', principal, JSON.stringify({ curation: authority })]);
    expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
    await db.query("UPDATE task_entity SET status = 'cancelled'");
    expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
    await db.query('UPDATE task_entity SET executionRunnerId = NULL, userProfileId = ?', [randomUUID()]);
    expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
    await db.query('UPDATE task_entity SET userProfileId = ?', [principal]);
    await db.getRepository(HistorySettingEntity).update(setting.id, { version: 1 });
    expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
    await db.getRepository(HistorySettingEntity).update(setting.id, { version: 2 });
    const write = await db.getRepository(MemoryCurationWriteEntity).save({
      taskId,
      triggerExecutionId: randomUUID(),
      backend: 'operational',
      scopeType: 'user',
      scopeId: principal,
      batchId: id,
      operation: 'memory_write_page',
      operationKey: id,
      requestHash: id,
      sourceIds: [],
      status: 'completed',
    });
    expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
    await db.getRepository(MemoryCurationWriteEntity).delete(write.id);
    const publication = await db.getRepository(ChronicleEntity).save({
      scopeType: 'user' as any,
      scopeId: principal,
      localDate: '2026-09-07',
      revision: 1,
      summary: 'Existing result',
      sources: [],
      batchId: id,
      taskId,
      agencyVersion: 'test',
      promptVersion: 'test',
    });
    let raceChecks = 0;
    await expect(
      retireStaleUnwrittenCuration(db, batch, async () => {
        if (++raceChecks === 2) throw new Error('owner revoked');
      }),
    ).rejects.toThrow('owner revoked');
    expect((await repo.findOneByOrFail({ id })).state).toBe('unknown');
    const recovery = new HistoryRecoveryService(
      db,
      {
        principal: async () => principal,
        setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }),
      } as any,
      {
        callTool: async () => {
          throw new Error('Must not call a provider');
        },
      } as any,
    );
    expect(await recovery.retry(id)).toEqual({ projectId: undefined, reconciled: true });
    const retired = await repo.findOneByOrFail({ id });
    expect(retired.state).toBe('cancelled');
    expect(retired.authority).toEqual(authority);
    expect(retired.attempts).toBe(1);
    expect(retired.sources).toEqual([oldReference]);
    expect(retired.errorCode).toBe('CURATION_POLICY_REVOKED_RESULTS_PRESERVED');
    expect(await db.getRepository(ChronicleEntity).findOneBy({ id: publication.id })).not.toBeNull();
    expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
    expect(checks).toBeGreaterThan(0);
    // Retired evidence is not a new automatic source; existing queued work can
    // now acquire the store without changing the original batch or source.
    expect(await pendingCurationSources(db, setting, setting, 'chronicle')).toEqual([]);
    expect((await queue.claim(freshBatch.id, principal))?.state).toBe('running');
    expect((await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: oldSource.id })).state).toBe('available');

    // Project policy did not change, but the owner's capture policy did.
    const projectId = randomUUID(),
      projectBatchId = randomUUID(),
      projectTaskId = randomUUID();
    await db.getRepository(HistorySettingEntity).save({
      principalId: principal,
      scopeType: 'project',
      scopeId: projectId,
      deviceId: setting.deviceId,
      version: 1,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      enabledAfter: new Date(),
    });
    const projectAuthority = { ...authority, batchId: projectBatchId, target: { type: 'project' as const, id: projectId }, capturePolicyVersion: 1 };
    const projectBatch = await repo.save(
      repo.create({
        id: projectBatchId,
        batchKey: projectBatchId,
        purpose: 'chronicle',
        authority: projectAuthority,
        sources: [{ id: randomUUID(), kind: 'computer-history', hash: 'a'.repeat(64), localDate: '2026-09-07', observedAt: new Date().toISOString() }],
        state: 'unknown',
        attempts: 1,
      }),
    );
    await db.query('INSERT INTO task_entity VALUES (?, ?, NULL, ?, ?, ?)', [
      projectTaskId,
      'cancelled',
      randomUUID(),
      principal,
      JSON.stringify({ curation: projectAuthority }),
    ]);
    expect(await retireStaleUnwrittenCuration(db, projectBatch, owner)).toBe(false);
    await db.query('UPDATE task_entity SET projectId = ? WHERE id = ?', [projectId, projectTaskId]);
    let projectAccess = true;
    const projectRecovery = new HistoryRecoveryService(
      db,
      {
        principal: async () => principal,
        setting: async (scope?: string) => db.getRepository(HistorySettingEntity).findOneByOrFail({ scopeId: scope ?? principal }),
        assertProject: async (scope: string, user: string) => {
          expect(scope).toBe(projectId);
          expect(user).toBe(principal);
          if (!projectAccess) throw new Error('Project access revoked');
          return { localFolderPath: '/synthetic/project' };
        },
      } as any,
      {
        callTool: async () => {
          throw new Error('Must not call a provider');
        },
      } as any,
    );
    projectAccess = false;
    await expect(projectRecovery.retry(projectBatchId)).rejects.toThrow('Project access revoked');
    expect((await repo.findOneByOrFail({ id: projectBatchId })).state).toBe('unknown');
    projectAccess = true;
    expect(await projectRecovery.retry(projectBatchId)).toEqual({ projectId, reconciled: true });
    const retiredProject = await repo.findOneByOrFail({ id: projectBatchId });
    expect(retiredProject.errorCode).toBe('CURATION_POLICY_REVOKED');
    expect(retiredProject.authority).toEqual(projectAuthority);
    expect(retiredProject.sources).toEqual(projectBatch.sources);
  } finally {
    await db.destroy();
  }
});
