import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TaskLifecycleNotifierContract } from '../../domain/contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../../domain/entities/task.entity';

@Injectable()
export class TaskLifecycleNotifierAdapter implements TaskLifecycleNotifierContract {
  constructor(
    @InjectPinoLogger(TaskLifecycleNotifierAdapter.name)
    private readonly logger: PinoLogger,
    @Optional()
    private readonly createNotificationUseCase?: CreateNotificationUseCase,
  ) {}

  async notifyCompleted(taskId: string, _agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} completed`);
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
