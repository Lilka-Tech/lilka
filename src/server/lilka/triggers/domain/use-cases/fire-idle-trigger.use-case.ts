import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { EvalTriggerDispatchRegistry } from '../contracts/eval-trigger-dispatch.contract';
import { IdleTimerRegistryContract } from '../contracts/idle-timer-registry.contract';
import { type IdleTimerTickEvent, IdleTimerTickHandlerContract } from '../contracts/idle-timer-tick-handler.contract';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { createTriggerExecutionEnvelope } from '../types/trigger-execution.types';
import { ChangeTriggerStatusUseCase } from './change-trigger-status.use-case';

@Injectable()
export class FireIdleTriggerUseCase extends IdleTimerTickHandlerContract {
  constructor(
    @InjectPinoLogger(FireIdleTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
    private readonly idleTimerRegistry: IdleTimerRegistryContract,
    private readonly moduleRef: ModuleRef,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
    @Optional() private readonly createNotificationUseCase?: CreateNotificationUseCase,
    @Optional() private readonly evalTriggerDispatch?: EvalTriggerDispatchRegistry,
  ) {
    super();
  }

  async handle(event: IdleTimerTickEvent): Promise<void> {
    this.logger.info({ subscriberId: event.subscriberId }, 'Idle timer expired');

    const trigger = await this.triggerRepository.findRunnableById(event.subscriberId);
    if (!trigger || trigger.type !== TriggerType.IDLE || !trigger.isActive) {
      this.logger.debug({ subscriberId: event.subscriberId }, 'Skipping inactive or missing idle trigger');
      return;
    }
    try {
      await this.triggerScopePolicy.assertRunnable(trigger);
    } catch (error) {
      this.logger.warn({ triggerId: trigger.id, reason: error instanceof Error ? error.message : String(error) }, 'Skipping stale idle trigger');
      return;
    }

    if (trigger.targetKind === 'eval' && trigger.projectId) {
      await this.evalTriggerDispatch?.dispatch({ trigger, projectId: trigger.projectId });
      if (trigger.runOnce) {
        const changeTriggerStatusUseCase = this.moduleRef.get(ChangeTriggerStatusUseCase, { strict: false });
        await changeTriggerStatusUseCase.execute(trigger.projectId, trigger.id, false);
      } else if (trigger.idleDuration) {
        this.idleTimerRegistry.register(trigger.id, trigger.idleDuration, trigger.projectId);
      }
      return;
    }

    if (!trigger.agencyId) {
      this.logger.warn({ triggerId: trigger.id }, 'Idle trigger has no agencyId configured');
      return;
    }

    const input = `Idle trigger fired: no messages for ${trigger.idleDuration ?? 'unknown duration'}.`;

    if (!trigger.projectId) {
      const message = 'Idle trigger is missing a project context';
      this.logger.warn({ triggerId: trigger.id }, message);
      if (this.createNotificationUseCase) {
        void this.createNotificationUseCase.execute({
          type: NotificationType.TRIGGER_FAILED,
          title: `Trigger falhou: ${trigger.name ?? 'Idle trigger'}`,
          description: message,
          metadata: { triggerId: trigger.id, idleDuration: trigger.idleDuration },
        });
      }
      if (trigger.idleDuration) this.idleTimerRegistry.register(trigger.id, trigger.idleDuration);
      return;
    }
    const [task, taskErr] = await this.taskExecution.createAgencyTask(trigger.agencyId, input, {
      projectId: trigger.projectId,
      triggerExecution: createTriggerExecutionEnvelope({ triggerId: trigger.id, type: trigger.type, projectId: trigger.projectId }),
    });
    if (taskErr) {
      this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create agency task for idle trigger');
      if (this.createNotificationUseCase) {
        void this.createNotificationUseCase.execute({
          type: NotificationType.TRIGGER_FAILED,
          title: `Trigger falhou: ${trigger.name ?? 'Idle trigger'}`,
          description: taskErr.message,
          metadata: { triggerId: trigger.id, idleDuration: trigger.idleDuration },
        });
      }
      // Re-register the timer so it can fire again
      if (trigger.idleDuration) {
        this.idleTimerRegistry.register(trigger.id, trigger.idleDuration);
      }
      return;
    }

    if (task) {
      this.taskExecution.executeSafely(task.id);
    }

    this.logger.info({ triggerId: trigger.id, taskId: task?.id }, 'Idle trigger executed successfully');

    if (trigger.runOnce) {
      if (!trigger.projectId) return;
      const changeTriggerStatusUseCase = this.moduleRef.get(ChangeTriggerStatusUseCase, { strict: false });
      await changeTriggerStatusUseCase.execute(trigger.projectId, trigger.id, false);
    } else if (trigger.idleDuration) {
      // Re-register the timer for the next cycle
      this.idleTimerRegistry.register(trigger.id, trigger.idleDuration);
    }
  }
}
