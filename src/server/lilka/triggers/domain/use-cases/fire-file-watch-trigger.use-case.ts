import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { FileChangeEvent } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/file-change-handler.contract';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { EvalTriggerDispatchRegistry } from '../contracts/eval-trigger-dispatch.contract';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { createTriggerExecutionEnvelope } from '../types/trigger-execution.types';

@Injectable()
export class FireFileWatchTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireFileWatchTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
    @Optional() private readonly evalTriggerDispatch?: EvalTriggerDispatchRegistry,
  ) {}

  async handle(event: FileChangeEvent): Promise<void> {
    this.logger.info({ subscriberId: event.subscriberId, filePath: event.filePath, event: event.event }, 'File watch trigger fired');

    const trigger = await this.triggerRepository.findRunnableById(event.subscriberId);
    if (!trigger || trigger.type !== TriggerType.FILE_WATCH || !trigger.isActive) {
      this.logger.debug({ subscriberId: event.subscriberId }, 'Skipping inactive or missing file-watch trigger');
      return;
    }
    try {
      await this.triggerScopePolicy.assertRunnable(trigger);
    } catch (error) {
      this.logger.warn({ triggerId: trigger.id, reason: error instanceof Error ? error.message : String(error) }, 'Skipping stale file-watch trigger');
      return;
    }

    if (trigger.targetKind === 'eval' && trigger.projectId) {
      await this.evalTriggerDispatch?.dispatch({ trigger, projectId: trigger.projectId, context: { filePath: event.filePath } });
      return;
    }

    if (!trigger.agencyId || !trigger.projectId) {
      this.logger.debug({ subscriberId: event.subscriberId }, 'Skipping file-watch trigger with no agencyId');
      return;
    }

    if (!trigger.folderPath) {
      this.logger.debug({ subscriberId: event.subscriberId }, 'Skipping file-watch trigger with no folderPath');
      return;
    }

    const input = `File ${event.event === 'add' ? 'added' : 'modified'}: ${event.filePath}`;
    const [task, taskErr] = await this.taskExecution.createAgencyTask(trigger.agencyId, input, {
      projectId: trigger.projectId,
      triggerExecution: createTriggerExecutionEnvelope({
        triggerId: trigger.id,
        type: trigger.type,
        projectId: trigger.projectId,
        source: { filePath: event.filePath },
      }),
    });
    if (taskErr) {
      this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create task for file-watch trigger');
      return;
    }

    if (task) {
      this.taskExecution.executeSafely(task.id);
    }
  }
}
