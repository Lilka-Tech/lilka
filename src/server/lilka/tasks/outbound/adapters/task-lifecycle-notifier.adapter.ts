import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskCompletionEvaluationContract } from '../../domain/contracts/task-completion-evaluation.contract';
import { TaskLifecycleNotifierContract } from '../../domain/contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../../domain/entities/task.entity';

@Injectable()
export class TaskLifecycleNotifierAdapter implements TaskLifecycleNotifierContract {
  constructor(
    @InjectPinoLogger(TaskLifecycleNotifierAdapter.name)
    private readonly logger: PinoLogger,
    @Optional()
    private readonly taskCompletionEvaluation?: TaskCompletionEvaluationContract,
  ) {}

  async notifyCompleted(taskId: string, _agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} completed, evaluating improvement signals`);
    await this.evaluateCompletedTask(taskId);
    this.logger.info(`completed`);
  }

  async notifyUpdated(task: TaskEntity): Promise<void> {
    this.logger.info(`Task ${task.id} updated`);
    this.logger.info(`completed`);
  }

  private async evaluateCompletedTask(taskId: string): Promise<void> {
    if (!this.taskCompletionEvaluation) {
      this.logger.debug(`No task completion evaluator configured for task ${taskId}`);
      return;
    }

    try {
      await this.taskCompletionEvaluation.evaluateCompletedTask(taskId);
    } catch (err) {
      this.logger.warn(`Signal evaluation failed for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
