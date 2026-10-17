import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as cron from 'node-cron';
import { type CronScheduleConfig, CronScheduleContract } from '../../domain/contracts/cron-schedule.contract';

type ScheduledJob = ReturnType<typeof cron.schedule>;

@Injectable()
export class NodeCronScheduleAdapter extends CronScheduleContract {
  private readonly oneShots = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly jobs = new Map<string, ScheduledJob>();

  constructor(
    @InjectPinoLogger(NodeCronScheduleAdapter.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  schedule(subscriberId: string, config: CronScheduleConfig, onTick: () => void): boolean {
    if (this.jobs.has(subscriberId) || this.oneShots.has(subscriberId)) {
      this.unschedule(subscriberId);
    }

    if (config.scheduledAt) {
      const instant = Date.parse(config.scheduledAt);
      if (!Number.isFinite(instant)) return false;
      // Overdue jobs run once on restart. Long delays are chunked below the JS timer limit.
      const arm = () => {
        const remaining = instant - Date.now();
        if (remaining <= 0) {
          this.oneShots.delete(subscriberId);
          onTick();
          return;
        }
        this.oneShots.set(subscriberId, setTimeout(arm, Math.min(remaining, 2_147_483_647)));
      };
      this.oneShots.set(subscriberId, setTimeout(arm, 0));
      return true;
    }

    if (!cron.validate(config.cronExpression)) {
      this.logger.error({ subscriberId, expression: config.cronExpression }, 'Invalid cron expression');
      return false;
    }

    const options: { scheduled?: boolean; timezone?: string } = { scheduled: false };
    if (config.timezone) {
      options.timezone = config.timezone;
    }

    this.logger.info({ subscriberId, expression: config.cronExpression, timezone: config.timezone }, 'Starting cron job');
    const job = cron.schedule(config.cronExpression, onTick, options);

    job.start();
    this.jobs.set(subscriberId, job);
    this.logger.debug({ subscriberId }, 'Cron job started');
    return true;
  }

  unschedule(subscriberId: string): void {
    const timer = this.oneShots.get(subscriberId);
    if (timer) clearTimeout(timer);
    this.oneShots.delete(subscriberId);
    const job = this.jobs.get(subscriberId);
    if (job) {
      job.stop();
      this.jobs.delete(subscriberId);
      this.logger.info({ subscriberId }, 'Cron job stopped');
    }
  }

  unscheduleAll(): void {
    for (const subscriberId of new Set([...this.jobs.keys(), ...this.oneShots.keys()])) {
      this.unschedule(subscriberId);
    }
  }
}
