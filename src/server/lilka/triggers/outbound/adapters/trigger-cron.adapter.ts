import { Injectable } from '@nestjs/common';
import * as cron from 'node-cron';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { BaseTriggerAdapter } from './base-trigger.adapter';

@Injectable()
export class TriggerCronAdapter extends BaseTriggerAdapter {
  private readonly jobs = new Map<string, ReturnType<typeof cron.schedule>>();

  protected supports(trigger: TriggerEntity): boolean {
    return trigger.type === 'cron';
  }

  protected startWatching(trigger: TriggerEntity): void {
    if (this.jobs.has(trigger.id)) return;
    if (!trigger.cronExpression) return;

    if (!cron.validate(trigger.cronExpression)) {
      this.logger.error({ triggerId: trigger.id, expression: trigger.cronExpression }, 'Invalid cron expression');
      return;
    }

    const options: { scheduled?: boolean; timezone?: string } = { scheduled: false };
    if (trigger.timezone) {
      options.timezone = trigger.timezone;
    }

    const expression = trigger.cronExpression;
    this.logger.info({ triggerId: trigger.id, expression, timezone: trigger.timezone }, 'Starting cron job');
    const job = cron.schedule(expression, () => this.triggerAgency(trigger.agencyId, `Cron trigger fired: ${expression}`), options);

    job.start();
    this.jobs.set(trigger.id, job);
    this.logger.debug({ triggerId: trigger.id }, 'Cron job started');
  }

  protected stopWatching(triggerId: string): void {
    const job = this.jobs.get(triggerId);
    if (job) {
      job.stop();
      this.jobs.delete(triggerId);
      this.logger.info({ triggerId }, 'Cron job stopped');
    }
  }
}
