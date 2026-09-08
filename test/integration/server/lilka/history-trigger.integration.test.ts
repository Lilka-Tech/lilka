import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryTriggerService } from '@/server/lilka/memories/domain/services/history-trigger.service';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';

it('registers one personal trigger, preserves null project ownership and checks current consent on every firing', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, TriggerEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  let principalId = randomUUID();
  const notifyUpdated = mock(() => {});
  const runScheduled = mock(async () => {});
  try {
    const setting = await db.getRepository(HistorySettingEntity).save({
      id: randomUUID(),
      principalId,
      scopeType: 'user',
      scopeId: principalId,
      deviceId: randomUUID(),
      chroniclesEnabled: true,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 1,
      enabledAfter: new Date(Date.now() - 3600_000),
      lastProcessedAt: null,
      captureState: 'disabled',
      lastCaptureAt: null,
    });
    const history = {
      principal: async () => principalId,
      setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }),
      assertProject: async () => {},
    };
    const service = new HistoryTriggerService(
      db,
      history as any,
      { get: (token: unknown) => (token === TriggerRuntimeNotifierContract ? { notifyUpdated } : { runScheduled }) } as any,
    );
    await service.sync();
    await service.sync();
    const rows = await db.getRepository(TriggerEntity).find();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.projectId).toBeNull();
    expect(rows[0]?.historySettingId).toBe(setting.id);
    const repo = new TriggerRepository({ info() {}, debug() {} } as any, db.getRepository(TriggerEntity));
    expect((await repo.findAllOwned()).map((row) => row.id)).toContain(setting.id);
    expect((await repo.findRunnableById(setting.id))?.id).toBe(setting.id);
    await service.fire(rows[0]!);
    expect(runScheduled).toHaveBeenCalledWith(undefined);
    principalId = randomUUID();
    await expect(service.fire(rows[0]!)).rejects.toThrow('owner');
    principalId = setting.principalId;
    await db.getRepository(HistorySettingEntity).update(setting.id, { chroniclesEnabled: false });
    await expect(service.fire(rows[0]!)).rejects.toThrow('disabled');
    expect(runScheduled).toHaveBeenCalledTimes(1);
    await service.sync();
    expect((await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id })).isActive).toBe(false);
    expect(notifyUpdated).toHaveBeenCalledTimes(4);
  } finally {
    await db.destroy();
  }
});

it('exposes project history extraction independently of the project Chronicle toggle', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, TriggerEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID();
    const projectId = randomUUID();
    const repo = db.getRepository(HistorySettingEntity);
    const defaults = {
      principalId,
      deviceId: randomUUID(),
      chroniclesEnabled: false,
      version: 1,
      enabledAfter: new Date(),
      rules: [],
      captureState: 'disabled',
    };
    const personal = await repo.save({
      ...defaults,
      scopeType: 'user',
      scopeId: principalId,
      policy: HistoryPolicySchema.parse({ enabled: true }),
      rules: [{ projectId, authorized: true, kind: 'app', value: 'com.example.editor' }],
    });
    const project = await repo.save({ ...defaults, scopeType: 'project', scopeId: projectId, policy: HistoryPolicySchema.parse({}) });
    const history = {
      principal: async () => principalId,
      setting: async (id?: string) => repo.findOneByOrFail({ id: id ? project.id : personal.id }),
      assertProject: async () => {},
    };
    const service = new HistoryTriggerService(db, history as any, { get: () => ({ notifyUpdated() {} }) } as any);
    await service.sync();
    const linked = await service.describe(projectId);
    expect(linked.active).toBe(true);
    expect(linked.memoryEnabled).toBe(true);
    expect(linked.chroniclesEnabled).toBe(false);
    expect(linked.canProcess).toBe(true);
    expect(linked.linkedRules[0]?.value).toBe('com.example.editor');
    await repo.update(personal.id, { rules: [] });
    await service.sync();
    const revoked = await service.describe(projectId);
    expect(revoked.active).toBe(false);
    expect(revoked.canProcess).toBe(false);
    await repo.update(project.id, { chroniclesEnabled: true });
    await service.sync();
    const chroniclesOnly = await service.describe(projectId);
    expect(chroniclesOnly.memoryEnabled).toBe(false);
    expect(chroniclesOnly.canProcess).toBe(true);
  } finally {
    await db.destroy();
  }
});

it('dispatches only consented pending reassessments without enabling capture or Chronicles', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, TriggerEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID();
    const settings = db.getRepository(HistorySettingEntity);
    const setting = await settings.save({
      principalId,
      scopeType: 'user',
      scopeId: principalId,
      deviceId: randomUUID(),
      chroniclesEnabled: false,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 1,
      enabledAfter: new Date(0),
    });
    const history = { principal: async () => principalId, setting: async () => settings.findOneByOrFail({ id: setting.id }) };
    const batches = db.getRepository(CurationBatchEntity);
    const id = randomUUID();
    const source = { id: randomUUID(), kind: 'conversation' as const, hash: 'a'.repeat(64), observedAt: new Date().toISOString(), localDate: '2026-09-08' };
    const batch = await batches.save({
      id,
      batchKey: 'scheduled-synthetic',
      purpose: 'memory',
      state: 'pending',
      sources: [source],
      authority: {
        principalId,
        batchId: id,
        target: { type: MemoryStoreScopeType.USER, id: principalId },
        policyVersion: 1,
        capturePolicyVersion: 1,
        deviceId: setting.deviceId,
        reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
      },
    });
    const curation = new HistoryCurationService(db, history as any, {} as any, {} as any, {} as any);
    const runs: Array<string | undefined> = [];
    curation.run = async (_project, batchId) => {
      runs.push(batchId);
      if (batchId) await batches.update(batchId, { state: 'completed' });
      return { processed: 0 };
    };
    const triggers = new HistoryTriggerService(
      db,
      history as any,
      { get: (token: unknown) => (token === TriggerRuntimeNotifierContract ? { notifyUpdated() {} } : curation) } as any,
    );
    await triggers.sync();
    expect((await triggers.describe()).active).toBe(false);
    await batches.update(id, {
      reassessmentResumeConsent: {
        version: 1,
        principalId,
        batchId: id,
        batchKey: batch.batchKey,
        policyVersion: 1,
        capturePolicyVersion: 1,
        authorizedAt: new Date().toISOString(),
      },
    });
    await triggers.sync();
    expect(await triggers.describe()).toMatchObject({ active: true, reassessmentPending: true, memoryEnabled: false, chroniclesEnabled: false });
    await batches.update(id, { sources: [{ ...source, kind: 'computer-history' }] });
    await triggers.sync();
    expect((await triggers.describe()).reassessmentPending).toBe(false);
    await batches.update(id, { sources: [source], authority: { ...batch.authority, target: { type: MemoryStoreScopeType.USER, id: randomUUID() } } });
    await triggers.sync();
    expect((await triggers.describe()).reassessmentPending).toBe(false);
    await batches.update(id, { authority: batch.authority });
    await batches.update(id, { state: 'unknown' });
    await triggers.sync();
    expect((await triggers.describe()).active).toBe(false);
    await batches.update(id, { state: 'pending' });
    await settings.update(setting.id, { version: 2 });
    await triggers.sync();
    expect((await triggers.describe()).active).toBe(false);
    await settings.update(setting.id, { version: 1 });
    await triggers.sync();
    await triggers.fire(await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id }));
    expect(runs).toEqual([undefined, id]);
    expect(await triggers.describe()).toMatchObject({ active: false, reassessmentPending: false });
    const current = await settings.findOneByOrFail({ id: setting.id });
    expect(current.policy.enabled).toBe(false);
    expect(current.chroniclesEnabled).toBe(false);
  } finally {
    await db.destroy();
  }
});
