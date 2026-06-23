import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class FireEventTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireEventTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
  ) {}

  async execute(eventType: TriggerType, context?: string): Promise<void> {
    const triggers = await this.triggerRepository.findByType(eventType);
    if (!triggers.length) return;

    this.logger.info({ eventType, count: triggers.length }, 'Firing event triggers');

    const input = context ?? `Event trigger fired: ${eventType}`;

    for (const trigger of triggers) {
      if (!trigger.isActive) continue;

      if (trigger.agentId) {
        const [task, err] = await this.taskExecution.createAgentTask(trigger.agentId, input);
        if (err) {
          this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agent task for event trigger');
          continue;
        }
        if (task) this.taskExecution.executeSafely(task.id);
      } else if (trigger.agencyId) {
        const [task, err] = await this.taskExecution.createAgencyTask(trigger.agencyId, input);
        if (err) {
          this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agency task for event trigger');
          continue;
        }
        if (task) this.taskExecution.executeSafely(task.id);
      }
    }
  }
}
