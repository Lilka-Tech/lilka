import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { BoardTaskLifecycleContract } from '../../domain/contracts/board-task-lifecycle.contract';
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
    @Optional()
    private readonly boardTaskLifecycle?: BoardTaskLifecycleContract,
    @Optional()
    private readonly createNotificationUseCase?: CreateNotificationUseCase,
  ) {}

  async notifyCompleted(taskId: string, _agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} completed, scheduling improvement signal evaluation`);
    void this.evaluateCompletedTask(taskId);
    void this.moveBoardTaskToValidation(taskId);
    void this.createTaskCompletedNotification(taskId);
    this.logger.info(`completed`);
  }

  async notifyFailed(taskId: string, _agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} failed, creating notification`);
    void this.createTaskFailedNotification(taskId);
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

  private async moveBoardTaskToValidation(taskId: string): Promise<void> {
    if (!this.boardTaskLifecycle) return;

    try {
      const boardTask = await this.boardTaskLifecycle.findByExecutionTaskId(taskId);
      if (boardTask && boardTask.status !== BoardTaskStatus.DONE) {
        await this.boardTaskLifecycle.updateStatus(boardTask.id, BoardTaskStatus.AWAITING_VALIDATION);
        this.logger.info(`Board task ${boardTask.id} moved to awaiting_validation`);
        if (this.createNotificationUseCase) {
          await this.createNotificationUseCase.execute({
            type: NotificationType.BOARD_TASK_AWAITING,
            title: `Tarefa aguardando validação: ${boardTask.title}`,
            metadata: { boardTaskId: boardTask.id, taskId },
          });
        }
      }
    } catch (err) {
      this.logger.warn(`Failed to move board task to validation for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async createTaskCompletedNotification(taskId: string): Promise<void> {
    if (!this.createNotificationUseCase) return;

    try {
      await this.createNotificationUseCase.execute({
        type: NotificationType.TASK_COMPLETED,
        title: 'Task concluída',
        metadata: { taskId },
      });
    } catch (err) {
      this.logger.warn(`Failed to create notification for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async createTaskFailedNotification(taskId: string): Promise<void> {
    if (!this.createNotificationUseCase) return;

    try {
      await this.createNotificationUseCase.execute({
        type: NotificationType.TASK_FAILED,
        title: 'Task falhou',
        metadata: { taskId },
      });
    } catch (err) {
      this.logger.warn(`Failed to create failed notification for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
