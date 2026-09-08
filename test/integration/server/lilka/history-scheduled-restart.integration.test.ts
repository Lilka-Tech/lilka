import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HistoryTriggerContract } from '@/server/lilka/memories/domain/contracts/history-trigger.contract';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryTriggerService } from '@/server/lilka/memories/domain/services/history-trigger.service';
import { CronTickHandlerContract } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { CronJobManagerService } from '@/server/lilka/scheduler/domain/services/cron-job-manager.service';
import { NodeCronScheduleAdapter } from '@/server/lilka/scheduler/outbound/adapters/node-cron-schedule.adapter';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { TriggerScopePolicyService } from '@/server/lilka/triggers/domain/services/trigger-scope-policy.service';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { TriggerRuntimeRegistrationAdapter } from '@/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter';

it.skipIf(process.env.LILKA_HISTORY_CRON_TEST !== '1')(
  'rebuilds persisted consent after database reopen and dispatches on the real minute clock',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'history-cron-restart-'));
    const options = { type: 'sqlite' as const, database: join(directory, 'fixture.db'), entities: [CurationBatchEntity, HistorySettingEntity, TriggerEntity] };
    let db = await new DataSource({ ...options, synchronize: true }).initialize();
    let manager: CronJobManagerService | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const owner = randomUUID();
      let principal = owner;
      const setting = await db.getRepository(HistorySettingEntity).save({
        principalId: owner,
        scopeType: 'user',
        scopeId: owner,
        deviceId: randomUUID(),
        version: 1,
        policy: HistoryPolicySchema.parse({}),
        chroniclesEnabled: false,
        rules: [],
        enabledAfter: new Date(0),
      });
      const id = randomUUID(),
        key = randomUUID();
      await db.getRepository(CurationBatchEntity).save({
        id,
        batchKey: key,
        purpose: 'memory',
        state: 'pending',
        sources: [],
        authority: {
          principalId: owner,
          batchId: id,
          policyVersion: 1,
          capturePolicyVersion: 1,
          target: { type: MemoryStoreScopeType.USER, id: owner },
          reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
        },
        reassessmentResumeConsent: {
          version: 1,
          principalId: owner,
          batchId: id,
          batchKey: key,
          policyVersion: 1,
          capturePolicyVersion: 1,
          authorizedAt: new Date().toISOString(),
        },
      });
      await db.destroy();
      db = await new DataSource({ ...options, synchronize: false }).initialize();
      expect(await db.getRepository(TriggerEntity).count()).toBe(0);
      const history = { principal: async () => principal, setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }) };
      const errors: unknown[] = [];
      const logger = { info() {}, debug() {}, warn() {}, error: (value: unknown) => errors.push(value) } as any;
      const bindings = new Map<unknown, unknown>();
      const modules = {
        get: (token: unknown) => {
          if (!bindings.has(token)) throw new Error('Missing test binding');
          return bindings.get(token);
        },
      } as any;
      const curation = new HistoryCurationService(db, history as any, {} as any, modules, {} as any);
      const dispatched: string[] = [];
      // Execution body remains synthetic: this test proves the actual clock and
      // routing/authorization, not model/provider execution.
      curation.run = async (_project, batchId) => {
        if (batchId) {
          dispatched.push(batchId);
          await db.getRepository(CurationBatchEntity).update(batchId, { state: 'completed' });
        }
        return { processed: 0 };
      };
      bindings.set(HistoryCurationService, curation);
      const triggers = new HistoryTriggerService(db, history as any, modules);
      bindings.set(HistoryTriggerContract, triggers);
      const repository = new TriggerRepository(logger, db.getRepository(TriggerEntity));
      const scope = new TriggerScopePolicyService({} as any, {} as any, {} as any, {} as any, modules);
      const fire = new FireCronTriggerUseCase(logger, repository, {} as any, {} as any, {} as any, modules, scope);
      let resolveTick!: () => void, rejectTick!: (error: unknown) => void;
      const tick = new Promise<void>((resolve, reject) => {
        resolveTick = resolve;
        rejectTick = reject;
      });
      bindings.set(CronTickHandlerContract, {
        handle: async (event: Parameters<typeof fire.handle>[0]) => {
          try {
            await fire.handle(event);
            if (dispatched.length) resolveTick();
          } catch (error) {
            rejectTick(error);
          }
        },
      });
      manager = new CronJobManagerService(logger, new NodeCronScheduleAdapter(logger), modules);
      const inactiveRegistry = { unregister() {} } as any;
      const registration = new TriggerRuntimeRegistrationAdapter(logger, repository, inactiveRegistry, manager, inactiveRegistry, scope);
      bindings.set(TriggerRuntimeNotifierContract, registration);
      await triggers.sync();
      const trigger = await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id });
      principal = randomUUID();
      await expect(triggers.assertRunnable(trigger)).rejects.toThrow('owner');
      principal = owner;
      await registration.syncRuntime();
      expect(trigger.cronExpression).toBe('* * * * *');
      deadline = setTimeout(() => rejectTick(new Error('Real minute tick did not dispatch')), 70_000);
      await tick;
      expect(dispatched).toEqual([id]);
      expect((await db.getRepository(TriggerEntity).findOneByOrFail({ id: setting.id })).isActive).toBe(false);
      expect((await db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id })).policy.enabled).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      if (deadline) clearTimeout(deadline);
      manager?.onApplicationShutdown();
      if (db.isInitialized) await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  },
  80_000,
);
