import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { StableAgentLifecycle } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { isGenerationBlocked } from '@/server/shared/modules/ai/generation-execution-policy';
import { EvalTriggerDispatchRegistry } from '../contracts/eval-trigger-dispatch.contract';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { createTriggerExecutionEnvelope, type TriggerSourceRefs } from '../types/trigger-execution.types';

@Injectable()
export class FireEventTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireEventTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
    @Optional() private readonly lifecycle?: StableAgentLifecycle,
    @Optional() private readonly evalTriggerDispatch?: EvalTriggerDispatchRegistry,
  ) {}

  async execute(event: { type: TriggerType; projectId: string; context?: string; source?: TriggerSourceRefs; firedAt?: Date }): Promise<void> {
    if (isGenerationBlocked()) return;
    const { type: eventType, projectId, context } = event;
    const triggers = await this.triggerRepository.findByProjectAndType(projectId, eventType);
    if (!triggers.length) return;

    this.logger.info({ eventType, count: triggers.length }, 'Firing event triggers');

    const input = context ?? `Event trigger fired: ${eventType}`;

    for (const trigger of triggers) {
      if (!trigger.isActive) continue;
      try {
        await this.triggerScopePolicy.assertRunnable(trigger);
      } catch (error) {
        this.logger.warn({ triggerId: trigger.id, projectId, reason: error instanceof Error ? error.message : String(error) }, 'Skipping stale event trigger');
        continue;
      }

      if (trigger.targetKind === 'eval') {
        await this.evalTriggerDispatch?.dispatch({ trigger, projectId, context: { firedAt: event.firedAt } });
        continue;
      }

      const taskContext = {
        projectId,
        triggerExecution: createTriggerExecutionEnvelope({ triggerId: trigger.id, type: eventType, projectId, firedAt: event.firedAt, source: event.source }),
      };

      const dispatch = async () => {
        if (trigger.agentId) {
          const [task, err] = await this.taskExecution.createAgentTask(trigger.agentId, input, taskContext);
          if (err) {
            this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agent task for event trigger');
            return;
          }
          if (task) this.taskExecution.executeSafely(task.id);
        } else if (trigger.agencyId) {
          const [task, err] = await this.taskExecution.createAgencyTask(trigger.agencyId, input, taskContext);
          if (err) {
            this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agency task for event trigger');
            return;
          }
          if (task) this.taskExecution.executeSafely(task.id);
        }
      };
      if (!this.lifecycle) throw new Error('Event Hook lifecycle is unavailable');
      await this.lifecycle.execute(
        {
          boundary: 'run',
          operationId: taskContext.triggerExecution.id,
          runId: taskContext.triggerExecution.id,
          planRevision: 0,
          projectId,
          agentId: trigger.agentId ?? undefined,
          operationKind: 'event-automation',
          trigger: 'event',
          triggerId: trigger.id,
        },
        dispatch,
      );
    }
  }
}
