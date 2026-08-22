import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TaskLifecycleNotifierContract } from '../../domain/contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../../domain/entities/task.entity';
import { TaskRepository } from '../../domain/repositories/task.repository';

const OUTPUT_SUMMARY_MAX_LEN = 280;

function truncateText(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
}

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/)[0]?.trim() ?? '';
}

@Injectable()
export class TaskLifecycleNotifierAdapter implements TaskLifecycleNotifierContract {
  constructor(
    @InjectPinoLogger(TaskLifecycleNotifierAdapter.name)
    private readonly logger: PinoLogger,
    @Optional()
    private readonly createNotificationUseCase?: CreateNotificationUseCase,
    @Optional()
    private readonly taskRepository?: TaskRepository,
  ) {}

  async notifyCompleted(taskId: string, agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} completed`);
    if (agencyId) {
      await this.createAgencyCompletedNotification(taskId);
    } else {
      await this.createTaskCompletedNotification(taskId);
    }
    this.logger.debug(`completed`);
  }

  async notifyFailed(taskId: string, _agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} failed, creating notification`);
    await this.createTaskFailedNotification(taskId);
  }

  async notifyUpdated(task: TaskEntity): Promise<void> {
    this.logger.info(`Task ${task.id} updated`);
    this.logger.debug(`completed`);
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

  private async createAgencyCompletedNotification(taskId: string): Promise<void> {
    if (!this.createNotificationUseCase) return;

    try {
      const task = this.taskRepository ? await this.taskRepository.findById(taskId) : null;
      const agencyName = task?.agency?.name ?? 'Agência';

      if (task?.useWorktree && task.agentFinalReport?.trim()) {
        const spawnedChildren = this.taskRepository ? await this.taskRepository.findBySpawnedByTaskId(taskId) : [];
        await this.createNotificationUseCase.execute({
          type: NotificationType.TASK_REPORT_READY,
          title: `Relatório pronto — ${agencyName}`,
          description: truncateText(firstLine(task.agentFinalReport), OUTPUT_SUMMARY_MAX_LEN) || null,
          metadata: {
            taskId,
            agencyId: task.agencyId ?? null,
            agencyName,
            worktreeBranch: task.worktreeBranch ?? null,
            worktreeHeadSha: task.worktreeHeadSha ?? null,
            worktreePersistedAt: task.worktreePersistedAt?.toISOString() ?? null,
            worktreeCompletionAction: task.worktreeCompletionAction ?? null,
            spawnedTaskIds: spawnedChildren.map((child) => child.id),
            notificationKind: 'final_report',
          },
        });
        return;
      }

      const outputSummary = task?.output ? truncateText(task.output, OUTPUT_SUMMARY_MAX_LEN) : null;

      await this.createNotificationUseCase.execute({
        type: NotificationType.AGENCY_COMPLETED,
        title: `${agencyName} concluída`,
        description: outputSummary,
        metadata: {
          taskId,
          agencyId: task?.agencyId ?? null,
          agencyName,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to create agency completion notification for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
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
