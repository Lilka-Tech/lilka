import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type CronJobConfig, CronJobRegistryContract } from '../contracts/cron-job-registry.contract';
import { CronScheduleContract } from '../contracts/cron-schedule.contract';
import { type CronTickEvent, CronTickHandlerContract } from '../contracts/cron-tick-handler.contract';

@Injectable()
export class CronJobManagerService extends CronJobRegistryContract implements OnApplicationShutdown {
  private readonly configs = new Map<string, CronJobConfig>();

  constructor(
    @InjectPinoLogger(CronJobManagerService.name)
    private readonly logger: PinoLogger,
    private readonly schedule: CronScheduleContract,
    private readonly moduleRef: ModuleRef,
  ) {
    super();
  }

  state(subscriberId: string) {
    return { registered: this.configs.has(subscriberId), nextFireAt: this.schedule.nextFireAt(subscriberId) };
  }

  register(config: CronJobConfig): void {
    if (this.configs.has(config.subscriberId)) {
      this.logger.warn({ subscriberId: config.subscriberId }, 'Cron job already registered, skipping');
      return;
    }

    this.startJob(config);
  }

  update(config: CronJobConfig): void {
    this.unregister(config.subscriberId);
    this.startJob(config);
  }

  unregister(subscriberId: string): void {
    this.schedule.unschedule(subscriberId);
    this.configs.delete(subscriberId);
  }

  onApplicationShutdown(): void {
    this.logger.info({ activeCount: this.configs.size }, 'Stopping cron jobs');
    this.schedule.unscheduleAll();
    this.configs.clear();
    this.logger.info('Cron jobs stopped');
  }

  private startJob(config: CronJobConfig): void {
    const started = this.schedule.schedule(
      config.subscriberId,
      { cronExpression: config.cronExpression, timezone: config.timezone, scheduledAt: config.scheduledAt },
      () => this.onTick(config),
    );

    if (started) {
      this.configs.set(config.subscriberId, config);
    }
  }

  private onTick(config: CronJobConfig): void {
    const event: CronTickEvent = {
      subscriberId: config.subscriberId,
      cronExpression: config.cronExpression,
    };

    const tickHandler = this.resolveTickHandler();
    if (!tickHandler) {
      this.logger.debug(event, 'Cron tick fired with no handler registered');
      return;
    }

    void Promise.resolve(tickHandler.handle(event)).catch((error) => {
      this.logger.error({ ...event, error: error instanceof Error ? error.message : String(error) }, 'Cron tick handler failed');
    });
  }

  private resolveTickHandler(): CronTickHandlerContract | null {
    try {
      return this.moduleRef.get(CronTickHandlerContract, { strict: false });
    } catch {
      return null;
    }
  }
}
