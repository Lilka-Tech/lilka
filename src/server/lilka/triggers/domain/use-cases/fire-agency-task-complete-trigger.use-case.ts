import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class FireAgencyTaskCompleteTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireAgencyTaskCompleteTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
  ) {}

  async execute(sourceAgencyId: string, context?: string): Promise<void> {
    const triggers = await this.triggerRepository.findByTypeAndSourceAgency(TriggerType.AGENCY_TASK_COMPLETE, sourceAgencyId);
    if (!triggers.length) return;

    this.logger.info({ sourceAgencyId, count: triggers.length }, 'Firing agency-task-complete triggers');

    const input = context ?? 'Task from agency completed.';

    for (const trigger of triggers) {
      if (!trigger.isActive || !trigger.agencyId) continue;

      const [task, err] = await this.taskExecution.createAgencyTask(trigger.agencyId, input);
      if (err) {
        this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agency task for agency-task-complete trigger');
        continue;
      }
      if (task) this.taskExecution.executeSafely(task.id);
    }
  }
}
