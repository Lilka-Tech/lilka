import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskLifecycleNotifierContract } from '../../domain/contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../../domain/entities/task.entity';
import { TaskDependencyService } from '../../domain/services/task-dependency.service';

@Injectable()
export class TaskLifecycleNotifierAdapter implements TaskLifecycleNotifierContract {
  constructor(
    @InjectPinoLogger(TaskLifecycleNotifierAdapter.name)
    private readonly logger: PinoLogger,
    private readonly moduleRef: ModuleRef,
  ) {}

  async notifyCompleted(taskId: string, _agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} completed, checking pending dependencies`);
    await this.getTaskDependencyService().tryRunPending();
    this.triggerEvaluation(taskId);
    this.logger.info(`completed`);
  }

  async notifyUpdated(task: TaskEntity): Promise<void> {
    this.logger.info(`Task ${task.id} updated, checking pending dependencies`);
    await this.getTaskDependencyService().tryRunPending();
    this.logger.info(`completed`);
  }

  private triggerEvaluation(taskId: string): void {
    try {
      const { SignalEvaluatorService } = require('@/server/lilka/improvements/domain/services/signal-evaluator.service');
      const evaluator = this.moduleRef.get(SignalEvaluatorService, { strict: false });
      if (evaluator) {
        evaluator.evaluateTask(taskId as never).catch((err: unknown) => {
          this.logger.warn(`Signal evaluation failed for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
        });
      }
    } catch {
      // SignalEvaluatorService not available
    }
  }

  private getTaskDependencyService(): TaskDependencyService {
    return this.moduleRef.get(TaskDependencyService, { strict: false });
  }
}
