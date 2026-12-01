import { Injectable } from '@nestjs/common';
import { CronExpressionParser } from 'cron-parser';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as cron from 'node-cron';
import { type CronScheduleConfig, CronScheduleContract } from '../../domain/contracts/cron-schedule.contract';

type ScheduledJob = { timer: ReturnType<typeof setTimeout>; nextFireAt: string };

/** Missing DST wall times shift forward by the gap; repeated wall times fire once. */
export function nextCronOccurrence(expression: string, timezone: string | undefined, after = new Date()): Date {
  const iterator = CronExpressionParser.parse(expression, { currentDate: after, tz: timezone });
  const fields = iterator.fields;
  for (let tries = 0; tries < 10000; tries++) {
    const next = iterator.next();
    // Preserve node-cron's AND semantics when both calendar day fields are restricted.
    if (
      fields.dayOfMonth.isWildcard ||
      fields.dayOfWeek.isWildcard ||
      (fields.dayOfMonth.values.some((value) => value === next.getDate()) && fields.dayOfWeek.values.some((value) => value === next.getDay()))
    )
      return next.toDate();
    // No time on this local day can match; avoid scanning every second.
    next.setHours(23);
    next.setMinutes(59);
    next.setSeconds(59);
    iterator.reset(next.toDate());
  }
  throw new Error('No matching cron occurrence');
}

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

  nextFireAt(subscriberId: string): string | null {
    return this.jobs.get(subscriberId)?.nextFireAt ?? null;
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

    try {
      // Compute each instant with the same timezone-aware parser exposed to the UI.
      // node-cron's walker can skip months around DST boundaries.
      const arm = () => {
        const next = nextCronOccurrence(config.cronExpression, config.timezone);
        const job: ScheduledJob = { nextFireAt: next.toISOString(), timer: undefined as never };
        const wait = () => {
          if (this.jobs.get(subscriberId) !== job) return;
          const remaining = next.getTime() - Date.now();
          if (remaining > 0) {
            job.timer = setTimeout(wait, Math.min(remaining, 2_147_483_647));
            return;
          }
          // Re-arm before dispatch so a callback can pause itself safely.
          arm();
          onTick();
        };
        job.timer = setTimeout(wait, Math.min(Math.max(next.getTime() - Date.now(), 0), 2_147_483_647));
        this.jobs.set(subscriberId, job);
      };
      arm();
    } catch {
      this.logger.error({ subscriberId }, 'Invalid cron schedule or timezone');
      return false;
    }

    return true;
  }

  unschedule(subscriberId: string): void {
    const timer = this.oneShots.get(subscriberId);
    if (timer) clearTimeout(timer);
    this.oneShots.delete(subscriberId);
    const job = this.jobs.get(subscriberId);
    if (job) {
      clearTimeout(job.timer);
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
