import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';

it('requires current policy and keeps unavailable dependencies pending without creating model tasks', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySettingEntity, HistorySourceEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID();
    const deviceId = randomUUID();
    const setting = await db.getRepository(HistorySettingEntity).save({
      principalId,
      deviceId,
      scopeType: 'user',
      scopeId: principalId,
      chroniclesEnabled: true,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 2,
      enabledAfter: new Date(0),
    });
    const source = await db.getRepository(HistorySourceEntity).save({
      principalId,
      deviceId,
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
    const batches = new CurationBatchService(db);
    const batch = await batches.enqueue({
      purpose: 'chronicle',
      authority: { principalId, target: { type: 'user', id: principalId }, policyVersion: 1 },
      sources: [{ id: source.id, kind: 'conversation', hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
    });
    const get = mock(() => {
      throw new Error('No task should be created');
    });
    const service = new HistoryCurationService(
      db,
      { setting: async () => setting, expire: async () => 0 } as any,
      batches,
      { get } as any,
      { collect: async () => 0 } as any,
    );
    const validateAgency = mock(async () => {});
    service.validateAgency = validateAgency;
    expect(await service.run()).toEqual({ processed: 0 });
    expect(get).not.toHaveBeenCalled();
    expect(validateAgency).not.toHaveBeenCalled();
    const stale = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id });
    expect(stale.state).toBe('failed');
    expect(stale.attempts).toBe(0);
    expect(stale.errorCode).toBe('CURATION_POLICY_REAUTHORIZATION_REQUIRED');
    await db.getRepository(CurationBatchEntity).update(batch.id, { state: 'pending', authority: { ...stale.authority, policyVersion: setting.version } });
    service.validateAgency = async () => {
      throw new Error('fixture dependencies unavailable');
    };
    expect(await service.run()).toEqual({ processed: 0 });
    expect(await service.run()).toEqual({ processed: 0 });
    const waiting = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id });
    expect(waiting.state).toBe('pending');
    expect(waiting.errorCode).toBe('CURATION_DEPENDENCIES_UNAVAILABLE');
    expect(waiting.attempts).toBe(0);
    expect(get).not.toHaveBeenCalled();
    service.validateAgency = async () => {};
    let admitted: CurationBatchEntity | undefined;
    get.mockImplementation(
      () =>
        ({
          execute: async () => {
            admitted = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id });
            // Deliberately stop at task creation: this test proves admission recovery,
            // not a successful model execution or provider write.
            throw new Error('fixture stops after recovered admission');
          },
        }) as never,
    );
    expect(await service.run()).toEqual({ processed: 0 });
    expect(admitted?.state).toBe('running');
    expect(admitted?.errorCode).toBeNull();
    expect(admitted?.attempts).toBe(1);
    expect(get).toHaveBeenCalledTimes(1);
    expect(await db.getRepository(CurationBatchEntity).count()).toBe(1);
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe('unknown');
    expect(await service.run()).toEqual({ processed: 0 });
    expect(get).toHaveBeenCalledTimes(1);
    await service.onModuleDestroy();
  } finally {
    await db.destroy();
  }
});

for (const interruption of ['deadline', 'shutdown'] as const)
  it(`revokes the batch before ${interruption} cancels an executor that never completes`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [HistorySettingEntity, HistorySourceEntity, CurationBatchEntity],
      synchronize: true,
    }).initialize();
    try {
      const principalId = randomUUID();
      const deviceId = randomUUID();
      const setting = await db.getRepository(HistorySettingEntity).save({
        principalId,
        deviceId,
        scopeType: 'user',
        scopeId: principalId,
        chroniclesEnabled: true,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(0),
      });
      // Accelerate only the in-process fixture; public policy validation still requires 30s.
      setting.policy.maxExecutionSeconds = interruption === 'deadline' ? 0.01 : 600;
      await db.getRepository(HistorySourceEntity).save({
        principalId,
        deviceId,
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
      const source = (await db.getRepository(HistorySourceEntity).find())[0]!;
      const batchService = new CurationBatchService(db);
      await batchService.enqueue({
        purpose: 'chronicle',
        authority: { principalId, target: { type: 'user', id: principalId }, policyVersion: setting.version },
        sources: [{ id: source.id, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
      });
      const taskId = randomUUID();
      const cancel = mock(async (id: string, context: any) => {
        const batch = (await db.getRepository(CurationBatchEntity).find())[0]!;
        expect(batch.state).toBe('unknown');
        expect(batch.leaseToken).toBeNull();
        expect(id).toBe(taskId);
        expect(context.reason).toBe(interruption === 'deadline' ? 'curation-budget-exceeded' : 'curation-shutdown');
      });
      let started!: () => void;
      const executionStarted = new Promise<void>((resolve) => {
        started = resolve;
      });
      const modules = {
        get: (token: unknown) => {
          if (token === CreateTaskUseCase) return { execute: async () => ({ task: { id: taskId }, cloudTask: null }) };
          if (token === ExecuteTaskUseCase)
            return {
              execute: () => {
                started();
                return new Promise(() => {});
              },
            };
          if (token === CancelTaskUseCase) return { execute: cancel };
          throw new Error('Unexpected dependency');
        },
      };
      const service = new HistoryCurationService(
        db,
        { setting: async () => setting, expire: async () => 0 } as any,
        new CurationBatchService(db),
        modules as any,
        { collect: async () => 0 } as any,
      );
      service.validateAgency = async () => {};
      const running = service.run();
      await executionStarted;
      if (interruption === 'shutdown') await service.onModuleDestroy();
      expect(await running).toEqual({ processed: 0 });
      expect(cancel).toHaveBeenCalledTimes(1);
      expect((await db.getRepository(CurationBatchEntity).find())[0]?.errorCode).toBe('PROVIDER_OR_EXECUTION_RECONCILIATION_REQUIRED');
      await service.onModuleDestroy();
      await expect(service.run()).rejects.toThrow('History curation is already running');
    } finally {
      await db.destroy();
    }
  });
