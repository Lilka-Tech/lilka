import { Injectable, Optional, type OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CronJobRegistryContract, type CronJobConfig } from '../contracts/cron-job-registry.contract';
import { CronScheduleContract } from '../contracts/cron-schedule.contract';
import { CronTickHandlerContract, type CronTickEvent } from '../contracts/cron-tick-handler.contract';

@Injectable()
export class CronJobManagerService extends CronJobRegistryContract implements OnApplicationShutdown {
  private readonly configs = new Map<string, CronJobConfig>();

  constructor(
    @InjectPinoLogger(CronJobManagerService.name)
    private readonly logger: PinoLogger,
    private readonly schedule: CronScheduleContract,
    @Optional() private readonly tickHandler?: CronTickHandlerContract,
  ) {
    super();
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
      { cronExpression: config.cronExpression, timezone: config.timezone },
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

    if (!this.tickHandler) {
      this.logger.debug(event, 'Cron tick fired with no handler registered');
      return;
    }

    void Promise.resolve(this.tickHandler.handle(event)).catch((error) => {
      this.logger.error(
        { ...event, error: error instanceof Error ? error.message : String(error) },
        'Cron tick handler failed',
      );
    });
  }
}
