import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { QueryTriggerByIdUseCase } from './query-trigger-by-id.use-case';

type CronTickEvent = {
  subscriberId: string;
  cronExpression: string;
  firedAt?: Date;
};

@Injectable()
export class FireCronTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireCronTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
    private readonly taskExecution: TaskExecutionContract,
    @Optional() private readonly createNotificationUseCase?: CreateNotificationUseCase,
  ) {}

  async handle(event: CronTickEvent): Promise<void> {
    this.logger.info({ subscriberId: event.subscriberId, cronExpression: event.cronExpression }, 'Cron trigger fired');

    const trigger = await this.queryTriggerByIdUseCase.execute(event.subscriberId);
    if (!trigger || trigger.type !== TriggerType.CRON || !trigger.isActive) {
      this.logger.debug({ subscriberId: event.subscriberId }, 'Skipping inactive or missing cron trigger');
      return;
    }

    const input = `Cron trigger fired: ${event.cronExpression}`;

    if (trigger.agentId) {
      const [task, taskErr] = await this.taskExecution.createAgentTask(trigger.agentId, input);
      if (taskErr) {
        this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create agent task for cron trigger');
        if (this.createNotificationUseCase) {
          void this.createNotificationUseCase.execute({
            type: NotificationType.TRIGGER_FAILED,
            title: `Trigger falhou: ${trigger.name ?? 'Cron trigger'}`,
            description: taskErr.message,
            metadata: { triggerId: trigger.id, cronExpression: event.cronExpression },
          });
        }
        return;
      }
      if (task) this.taskExecution.executeSafely(task.id);
      return;
    }

    if (!trigger.agencyId) return;

    const [task, taskErr] = await this.taskExecution.createAgencyTask(trigger.agencyId, input);
    if (taskErr) {
      this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create task for cron trigger');
      if (this.createNotificationUseCase) {
        void this.createNotificationUseCase.execute({
          type: NotificationType.TRIGGER_FAILED,
          title: `Trigger falhou: ${trigger.name ?? 'Cron trigger'}`,
          description: taskErr.message,
          metadata: { triggerId: trigger.id, cronExpression: event.cronExpression },
        });
      }
      return;
    }

    if (task) {
      this.taskExecution.executeSafely(task.id);
    }
  }
}
