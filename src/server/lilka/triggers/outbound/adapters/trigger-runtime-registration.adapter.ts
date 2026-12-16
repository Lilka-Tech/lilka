import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CronJobRegistryContract } from '@/server/lilka/scheduler/domain/contracts/cron-job-registry.contract';
import { PersistentWatchRegistryContract } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/persistent-watch-registry.contract';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { IdleTimerRegistryContract } from '../../domain/contracts/idle-timer-registry.contract';
import { TriggerRuntimeNotifierContract } from '../../domain/contracts/trigger-runtime-notifier.contract';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { TriggerRepository } from '../../domain/repositories/trigger.repository';
import { TriggerScopePolicyService } from '../../domain/services/trigger-scope-policy.service';

@Injectable()
export class TriggerRuntimeRegistrationAdapter extends TriggerRuntimeNotifierContract {
  constructor(
    @InjectPinoLogger(TriggerRuntimeRegistrationAdapter.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly watchRegistry: PersistentWatchRegistryContract,
    private readonly cronRegistry: CronJobRegistryContract,
    private readonly idleTimerRegistry: IdleTimerRegistryContract,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
  ) {
    super();
  }

  async syncRuntime(): Promise<void> {
    this.logger.info('Syncing active triggers with runtime registries');
    await this.triggerRepository.reconcileInterruptedAttempts?.().catch((error) => {
      this.logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'Failed to reconcile interrupted trigger attempts');
    });
    const triggers = await this.triggerRepository.findAllOwned();

    for (const trigger of triggers) {
      if (trigger.isActive) {
        try {
          await this.triggerScopePolicy.assertRunnable(trigger);
          this.registerTrigger(trigger);
        } catch (error) {
          this.logger.warn(
            { triggerId: trigger.id, reason: error instanceof Error ? error.message : String(error) },
            'Skipping invalid trigger during runtime sync',
          );
        }
      }
    }

    this.logger.info({ activeCount: triggers.filter((trigger) => trigger.isActive).length }, 'Trigger runtime sync completed');
  }

  notifyCreated(trigger: TriggerEntity): void {
    if (!trigger.isActive) return;
    this.logger.info({ triggerId: trigger.id, type: trigger.type }, 'Registering created trigger');
    this.registerTrigger(trigger);
  }

  notifyUpdated(trigger: TriggerEntity): void {
    this.logger.info({ triggerId: trigger.id, type: trigger.type }, 'Updating trigger registration');
    if (!trigger.isActive) {
      this.unregisterTrigger(trigger);
      return;
    }

    this.updateTrigger(trigger);
  }

  notifyDeleted(trigger: TriggerEntity): void {
    this.logger.info({ triggerId: trigger.id, type: trigger.type }, 'Unregistering deleted trigger');
    this.unregisterTrigger(trigger);
  }

  private registerTrigger(trigger: TriggerEntity): void {
    if (trigger.type === TriggerType.FILE_WATCH) {
      if (!trigger.folderPath) return;
      this.watchRegistry.register({
        subscriberId: trigger.id,
        folderPath: trigger.folderPath,
        filePattern: trigger.filePattern ?? undefined,
        watchForAdditions: trigger.watchForAdditions,
        watchForModifications: trigger.watchForModifications,
      });
      return;
    }

    if (trigger.type === TriggerType.CRON) {
      if (!trigger.cronExpression) return;
      this.cronRegistry.register({
        subscriberId: trigger.id,
        cronExpression: trigger.cronExpression,
        timezone: trigger.timezone ?? undefined,
        scheduledAt: trigger.scheduledAt ?? undefined,
      });
      return;
    }

    if (trigger.type === TriggerType.IDLE) {
      if (!trigger.idleDuration) return;
      this.idleTimerRegistry.register(trigger.id, trigger.idleDuration, trigger.projectId);
    }
  }

  private updateTrigger(trigger: TriggerEntity): void {
    if (trigger.type === TriggerType.FILE_WATCH) {
      if (!trigger.folderPath) {
        this.watchRegistry.unregister(trigger.id);
        this.cronRegistry.unregister(trigger.id);
        this.idleTimerRegistry.unregister(trigger.id);
        return;
      }

      this.cronRegistry.unregister(trigger.id);
      this.idleTimerRegistry.unregister(trigger.id);
      this.watchRegistry.update({
        subscriberId: trigger.id,
        folderPath: trigger.folderPath,
        filePattern: trigger.filePattern ?? undefined,
        watchForAdditions: trigger.watchForAdditions,
        watchForModifications: trigger.watchForModifications,
      });
      return;
    }

    if (trigger.type === TriggerType.CRON) {
      if (!trigger.cronExpression) {
        this.unregisterTrigger(trigger);
        return;
      }

      this.watchRegistry.unregister(trigger.id);
      this.idleTimerRegistry.unregister(trigger.id);
      this.cronRegistry.update({
        subscriberId: trigger.id,
        cronExpression: trigger.cronExpression,
        timezone: trigger.timezone ?? undefined,
        scheduledAt: trigger.scheduledAt ?? undefined,
      });
      return;
    }

    if (trigger.type === TriggerType.IDLE) {
      if (!trigger.idleDuration) {
        this.unregisterTrigger(trigger);
        return;
      }

      this.watchRegistry.unregister(trigger.id);
      this.cronRegistry.unregister(trigger.id);
      this.idleTimerRegistry.update(trigger.id, trigger.idleDuration);
      return;
    }
    this.unregisterTrigger(trigger);
  }

  private unregisterTrigger(trigger: TriggerEntity): void {
    this.watchRegistry.unregister(trigger.id);
    this.cronRegistry.unregister(trigger.id);
    this.idleTimerRegistry.unregister(trigger.id);
  }
}
