import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PinoLogger } from 'nestjs-pino';
import { TaskServiceContract } from '@/server/lilka/tasks/domain/contracts/task-service.contract';
import { TaskExecutionContract } from '../../domain/contracts/task-execution.contract';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { QueryTriggersUseCase } from '../../domain/use-cases/query-triggers.use-case';

/**
 * Base class for trigger adapters (file watchers, cron, etc.). Encapsulates
 * the shared lifecycle and event plumbing so concrete adapters only implement
 * the parts specific to their trigger type.
 */
@Injectable()
export abstract class BaseTriggerAdapter implements OnApplicationBootstrap, OnApplicationShutdown {
  protected readonly active = new Set<string>();

  constructor(
    protected readonly logger: PinoLogger,
    protected readonly queryTriggersUseCase: QueryTriggersUseCase,
    @Inject(TaskServiceContract)
    protected readonly taskService: TaskServiceContract,
    @Inject(TaskExecutionContract)
    protected readonly taskExecution: TaskExecutionContract,
  ) {}

  protected abstract supports(trigger: TriggerEntity): boolean;
  protected abstract startWatching(trigger: TriggerEntity): void;
  protected abstract stopWatching(triggerId: string): void;

  async onApplicationBootstrap(): Promise<void> {
    this.logger.info('Starting trigger watchers');
    const triggers = await this.queryTriggersUseCase.execute();
    for (const trigger of triggers) {
      if (trigger.isActive && this.supports(trigger)) {
        this.startWatching(trigger);
        this.active.add(trigger.id);
      }
    }
    this.logger.info({ activeCount: this.active.size }, 'Trigger watchers started');
  }

  async onApplicationShutdown(): Promise<void> {
    this.logger.info({ activeCount: this.active.size }, 'Stopping trigger watchers');
    for (const id of Array.from(this.active)) {
      this.stopWatching(id);
      this.active.delete(id);
    }
    this.logger.info('Trigger watchers stopped');
  }

  @OnEvent('trigger.created')
  onTriggerCreated(trigger: TriggerEntity): void {
    if (!this.supports(trigger) || !trigger.isActive) return;
    this.logger.info({ triggerId: trigger.id, type: trigger.type }, 'Trigger created, starting watcher');
    this.startWatching(trigger);
    this.active.add(trigger.id);
  }

  @OnEvent('trigger.updated')
  onTriggerUpdated(trigger: TriggerEntity): void {
    if (this.active.has(trigger.id)) {
      this.logger.info({ triggerId: trigger.id }, 'Trigger updated, stopping watcher');
      this.stopWatching(trigger.id);
      this.active.delete(trigger.id);
    }
    if (this.supports(trigger) && trigger.isActive) {
      this.logger.info({ triggerId: trigger.id, type: trigger.type }, 'Trigger updated, starting watcher');
      this.startWatching(trigger);
      this.active.add(trigger.id);
    }
  }

  @OnEvent('trigger.deleted')
  onTriggerDeleted(trigger: TriggerEntity): void {
    if (this.active.has(trigger.id)) {
      this.logger.info({ triggerId: trigger.id }, 'Trigger deleted, stopping watcher');
      this.stopWatching(trigger.id);
      this.active.delete(trigger.id);
    }
  }

  protected triggerAgency(agencyId: string, input: string): void {
    this.logger.info({ agencyId, input }, 'Triggering agency');

    void (async () => {
      try {
        const [task, taskErr] = await this.taskService.create({
          type: 'agency',
          agencyId,
          input,
        });
        if (taskErr) {
          this.logger.error({ agencyId, input, error: taskErr.message }, 'Failed to create task for agency');
          return;
        }
        if (task) {
          this.logger.debug({ taskId: task.id }, 'Executing task');
          this.taskExecution.executeSafely(task.id);
        }
      } catch (error) {
        this.logger.error({ agencyId, input, error: error instanceof Error ? error.message : String(error) }, 'Agency execution failed');
      }
    })();
  }
}
