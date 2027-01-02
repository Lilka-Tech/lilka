import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { EvalTriggerDispatchRegistry } from '../contracts/eval-trigger-dispatch.contract';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { createTriggerExecutionEnvelope } from '../types/trigger-execution.types';

@Injectable()
export class FireAgencyTaskCompleteTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireAgencyTaskCompleteTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
    @Optional() private readonly evalTriggerDispatch?: EvalTriggerDispatchRegistry,
  ) {}

  async execute(projectId: string, sourceAgencyId: string, context?: string, sourceTaskId?: string): Promise<void> {
    const triggers = await this.triggerRepository.findByProjectTypeAndSourceAgency(projectId, TriggerType.AGENCY_TASK_COMPLETE, sourceAgencyId);
    if (!triggers.length) return;

    this.logger.info({ sourceAgencyId, count: triggers.length }, 'Firing agency-task-complete triggers');

    const input = context ?? 'Task from agency completed.';

    for (const trigger of triggers) {
      if (!trigger.isActive) continue;
      if (trigger.targetKind !== 'eval' && !trigger.agencyId) continue;
      try {
        await this.triggerScopePolicy.assertRunnable(trigger);
      } catch (error) {
        this.logger.warn(
          { triggerId: trigger.id, projectId, reason: error instanceof Error ? error.message : String(error) },
          'Skipping stale agency completion trigger',
        );
        continue;
      }

      if (trigger.targetKind === 'eval') {
        await this.evalTriggerDispatch?.dispatch({ trigger, projectId, context: { sourceAgencyId, sourceTaskId } });
        continue;
      }

      if (!trigger.agencyId) continue;
      const [task, err] = await this.taskExecution.createAgencyTask(trigger.agencyId, input, {
        projectId,
        triggerExecution: createTriggerExecutionEnvelope({
          triggerId: trigger.id,
          type: trigger.type,
          projectId,
          source: { agencyId: sourceAgencyId, taskId: sourceTaskId },
        }),
      });
      if (err) {
        this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agency task for agency-task-complete trigger');
        continue;
      }
      if (task) this.taskExecution.executeSafely(task.id);
    }
  }
}
