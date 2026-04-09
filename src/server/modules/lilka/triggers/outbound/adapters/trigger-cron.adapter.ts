import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import * as cron from 'node-cron';
import { TaskRepository } from '@/server/modules/lilka/tasks/domain/repositories/task.repository';
import { TaskExecutionService } from '@/server/modules/lilka/tasks/domain/services/task-execution.service';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { TriggerService } from '../../domain/services/trigger.service';

@Injectable()
export class TriggerCronAdapter implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TriggerCronAdapter.name);
  private readonly jobs = new Map<string, ReturnType<typeof cron.schedule>>();

  constructor(
    private readonly triggerService: TriggerService,
    private readonly taskRepository: TaskRepository,
    private readonly taskExecution: TaskExecutionService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const activeTriggers = await this.triggerService.queryTriggers();
    for (const trigger of activeTriggers) {
      if (trigger.isActive && trigger.type === 'cron') {
        this.startCronJob(trigger);
      }
    }
  }

  async onApplicationShutdown(): Promise<void> {
    for (const [id] of this.jobs) {
      this.stopCronJob(id);
    }
  }

  @OnEvent('trigger.created')
  onTriggerCreated(trigger: TriggerEntity): void {
    if (trigger.type !== 'cron') return;
    if (trigger.isActive) {
      this.startCronJob(trigger);
    }
  }

  @OnEvent('trigger.updated')
  onTriggerUpdated(trigger: TriggerEntity): void {
    if (trigger.type !== 'cron') {
      this.stopCronJob(trigger.id);
      return;
    }
    this.stopCronJob(trigger.id);
    if (trigger.isActive) {
      this.startCronJob(trigger);
    }
  }

  @OnEvent('trigger.deleted')
  onTriggerDeleted(trigger: TriggerEntity): void {
    this.stopCronJob(trigger.id);
  }

  startCronJob(trigger: TriggerEntity): void {
    if (!trigger.isActive) return;
    if (this.jobs.has(trigger.id)) return;
    if (!trigger.cronExpression) return;

    if (!cron.validate(trigger.cronExpression)) {
      this.logger.error(`Invalid cron expression for trigger ${trigger.id}: ${trigger.cronExpression}`);
      return;
    }

    const options: { scheduled?: boolean; timezone?: string } = { scheduled: false };
    if (trigger.timezone) {
      options.timezone = trigger.timezone;
    }

    const task = cron.schedule(
      trigger.cronExpression,
      () => this.triggerAgency(trigger.agencyId, trigger.cronExpression!),
      options,
    );

    task.start();
    this.jobs.set(trigger.id, task);
    this.logger.log(`Started cron job "${trigger.cronExpression}" for trigger ${trigger.id}`);
  }

  stopCronJob(triggerId: string): void {
    const job = this.jobs.get(triggerId);
    if (job) {
      job.stop();
      this.jobs.delete(triggerId);
      this.logger.log(`Stopped cron job for trigger ${triggerId}`);
    }
  }

  private triggerAgency(agencyId: string, cronExpression: string): void {
    const input = `Cron trigger fired: ${cronExpression}`;
    this.logger.log(`Triggering agency ${agencyId} — ${input}`);

    void (async () => {
      try {
        const task = await this.taskRepository.create({
          type: 'agency',
          agencyId,
          input,
        });
        if (task) {
          this.taskExecution.executeSafely(task.id);
        }
      } catch (error) {
        this.logger.error(`Agency ${agencyId} execution failed for cron ${cronExpression}`, error);
      }
    })();
  }
}
