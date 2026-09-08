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
import { HistoryRecoveryService } from '@/server/lilka/memories/domain/services/history-recovery.service';

it('requires an unambiguous current project rule before reauthorizing capture evidence', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, HistorySourceEntity, CurationBatchEntity, ChronicleEntity, MemoryCurationWriteEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID(),
      deviceId = randomUUID(),
      projectId = randomUUID(),
      batchId = randomUUID();
    const settings = db.getRepository(HistorySettingEntity);
    const personal = await settings.save({
      principalId,
      scopeType: 'user',
      scopeId: principalId,
      deviceId,
      version: 2,
      chroniclesEnabled: false,
      policy: HistoryPolicySchema.parse({ enabled: true }),
      rules: [],
      enabledAfter: new Date(0),
    });
    const project = await settings.save({
      principalId,
      scopeType: 'project',
      scopeId: projectId,
      deviceId: randomUUID(),
      version: 2,
      chroniclesEnabled: true,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      enabledAfter: new Date(0),
    });
    const source = await db.getRepository(HistorySourceEntity).save({
      principalId,
      projectId,
      deviceId,
      sourceKey: randomUUID(),
      kind: 'computer-history',
      policyVersion: 1,
      hash: 'a'.repeat(64),
      observedAt: new Date(),
      localDate: '2026-09-07',
      textPath: 'fixture',
      state: 'available',
      byteSize: 0,
    });
    const batches = db.getRepository(CurationBatchEntity);
    await batches.save({
      id: batchId,
      batchKey: batchId,
      purpose: 'chronicle',
      state: 'failed',
      attempts: 0,
      errorCode: 'CURATION_POLICY_REAUTHORIZATION_REQUIRED',
      authority: { principalId, deviceId, target: { type: 'project', id: projectId }, batchId, policyVersion: 1, capturePolicyVersion: 1 },
      sources: [{ id: source.id, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
    });
    const service = new HistoryRecoveryService(
      db,
      {
        principal: async () => principalId,
        setting: async (id?: string) => (id ? project : personal),
        assertProject: async (id: string, owner: string) => {
          expect(id).toBe(projectId);
          expect(owner).toBe(principalId);
          return { id };
        },
        readSource: async () => ({ source, content: { appId: 'fixture-editor' } }),
      } as any,
      {} as any,
    );
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Project attribution revoked');
    const rule = { kind: 'app' as const, value: 'fixture-editor', projectId, authorized: true as const };
    personal.rules = [rule, { ...rule, projectId: randomUUID() }];
    await settings.save(personal);
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Project attribution revoked');
    expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('failed');
    personal.rules = [rule];
    await settings.save(personal);
    expect(await service.reauthorizeUnstarted(batchId)).toEqual({ projectId });
    expect((await batches.findOneByOrFail({ id: batchId })).authority.target).toEqual({ type: 'project', id: projectId });
  } finally {
    await db.destroy();
  }
});

it('explicitly reauthorizes only unstarted batches with current available evidence and records the old envelope', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, HistorySourceEntity, CurationBatchEntity, ChronicleEntity, MemoryCurationWriteEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID(),
      deviceId = randomUUID(),
      batchId = randomUUID();
    const setting = await db.getRepository(HistorySettingEntity).save({
      principalId,
      scopeType: 'user',
      scopeId: principalId,
      deviceId,
      version: 2,
      chroniclesEnabled: true,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      enabledAfter: new Date(0),
    });
    const sources = db.getRepository(HistorySourceEntity),
      batches = db.getRepository(CurationBatchEntity);
    const source = await sources.save({
      principalId,
      deviceId,
      sourceKey: randomUUID(),
      kind: 'conversation',
      policyVersion: 1,
      hash: 'a'.repeat(64),
      observedAt: new Date(),
      localDate: '2026-09-07',
      textPath: 'fixture',
      state: 'available',
      byteSize: 0,
    });
    const authority = { principalId, target: { type: 'user' as const, id: principalId }, batchId, policyVersion: 1 };
    await batches.save({
      id: batchId,
      batchKey: batchId,
      authority,
      purpose: 'chronicle',
      sources: [{ id: source.id, kind: 'conversation', hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
      state: 'failed',
      attempts: 0,
      errorCode: 'CURATION_POLICY_REAUTHORIZATION_REQUIRED',
    });
    let activePrincipal = principalId;
    let afterRead: (() => Promise<void>) | undefined;
    const service = new HistoryRecoveryService(
      db,
      {
        principal: async () => activePrincipal,
        setting: async () => setting,
        readSource: async (id: string) => {
          const source = await sources.findOneByOrFail({ id });
          const callback = afterRead;
          afterRead = undefined;
          await callback?.();
          return { source, content: null };
        },
      } as any,
      {} as any,
    );
    activePrincipal = randomUUID();
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('not found');
    activePrincipal = principalId;
    await sources.update(source.id, { state: 'expired' });
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('no longer available');
    await sources.update(source.id, { state: 'available' });
    await batches.update(batchId, { attempts: 1 });
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Only unstarted');
    await batches.update(batchId, { attempts: 0 });
    afterRead = async () => {
      await db.getRepository(HistorySettingEntity).update(setting.id, { version: 3 });
    };
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Policy changed during');
    expect((await batches.findOneByOrFail({ id: batchId })).authority).toEqual(authority);
    await db.getRepository(HistorySettingEntity).update(setting.id, { version: 2 });
    afterRead = async () => {
      await sources.update(source.id, { state: 'deleted' });
    };
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('evidence changed during');
    await sources.update(source.id, { state: 'available' });
    const publications = db.getRepository(ChronicleEntity);
    const publication = await publications.save({
      scopeType: 'user' as any,
      scopeId: principalId,
      localDate: source.localDate,
      revision: 1,
      summary: 'Existing result',
      sources: [],
      batchId,
      taskId: randomUUID(),
      agencyVersion: 'fixture',
      promptVersion: 'fixture',
    });
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Existing results require reconciliation');
    expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('failed');
    await publications.delete(publication.id);
    const writes = db.getRepository(MemoryCurationWriteEntity);
    const write = await writes.save({
      taskId: randomUUID(),
      triggerExecutionId: randomUUID(),
      backend: 'operational',
      scopeType: 'user',
      scopeId: principalId,
      batchId,
      operation: 'memory_write_page',
      requestHash: 'fixture',
      operationKey: randomUUID(),
      request: { path: 'fixture', body: 'Existing result' },
      sourceIds: [source.id],
      status: 'unknown',
    });
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Existing results require reconciliation');
    await writes.delete(write.id);
    const concurrent = await Promise.allSettled([service.reauthorizeUnstarted(batchId), service.reauthorizeUnstarted(batchId)]);
    expect(concurrent.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(concurrent.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const updated = await batches.findOneByOrFail({ id: batchId });
    expect(updated.state).toBe('pending');
    expect(updated.attempts).toBe(0);
    expect(updated.authority.policyVersion).toBe(2);
    expect(updated.authority.target).toEqual(authority.target);
    const [audit] = await db.query('SELECT * FROM history_batch_reauthorization');
    expect(JSON.parse(audit.previousAuthority)).toEqual(authority);
    expect(JSON.parse(audit.nextAuthority)).toEqual(updated.authority);
    expect(await db.query('SELECT * FROM history_batch_reauthorization')).toHaveLength(1);
    await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Only unstarted');
  } finally {
    await db.destroy();
  }
});
