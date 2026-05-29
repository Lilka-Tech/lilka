import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  CronTickEvent,
  CronTickHandlerContract,
} from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { QueryTriggerByIdUseCase } from './query-trigger-by-id.use-case';

@Injectable()
export class FireCronTriggerUseCase extends CronTickHandlerContract {
  constructor(
    @InjectPinoLogger(FireCronTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
    private readonly taskExecution: TaskExecutionContract,
  ) {
    super();
  }

  async handle(event: CronTickEvent): Promise<void> {
    this.logger.info({ subscriberId: event.subscriberId, cronExpression: event.cronExpression }, 'Cron trigger fired');

    const trigger = await this.queryTriggerByIdUseCase.execute(event.subscriberId);
    if (!trigger || trigger.type !== TriggerType.CRON || !trigger.isActive) {
      this.logger.debug({ subscriberId: event.subscriberId }, 'Skipping inactive or missing cron trigger');
      return;
    }

    const input = `Cron trigger fired: ${event.cronExpression}`;
    const [task, taskErr] = await this.taskExecution.createAgencyTask(trigger.agencyId, input);
    if (taskErr) {
      this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create task for cron trigger');
      return;
    }

    if (task) {
      this.taskExecution.executeSafely(task.id);
    }
  }
}
