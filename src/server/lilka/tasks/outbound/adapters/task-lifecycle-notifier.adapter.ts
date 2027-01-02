import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TaskLifecycleNotifierContract } from '../../domain/contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../../domain/entities/task.entity';
import { TaskRepository } from '../../domain/repositories/task.repository';
import type { PendingHumanGateState } from '../../domain/types/task.types';

const OUTPUT_SUMMARY_MAX_LEN = 280;

function truncateText(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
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

  async notifyFailed(taskId: string, agencyId: string | null): Promise<void> {
    this.logger.info(`Task ${taskId} failed, creating notification`);
    if (agencyId) {
      await this.createAgencyFailedNotification(taskId);
    } else {
      await this.createTaskFailedNotification(taskId);
    }
  }

  async notifyUpdated(task: TaskEntity): Promise<void> {
    this.logger.info(`Task ${task.id} updated`);
    this.logger.debug(`completed`);
  }

  async notifyAwaitingHuman(taskId: string, agencyId: string | null, gate: PendingHumanGateState): Promise<void> {
    this.logger.info(`Task ${taskId} paused at human gate "${gate.stepName}"`);
    if (!this.createNotificationUseCase) return;
    try {
      const task = this.taskRepository ? await this.taskRepository.findById(taskId) : null;
      const agencyName = task?.agency?.name ?? 'Line';
      const preview = gate.receivedHandoff.instruction ? truncateText(gate.receivedHandoff.instruction, OUTPUT_SUMMARY_MAX_LEN) : null;
      await this.createNotificationUseCase.execute({
        type: NotificationType.HUMAN_GATE_PENDING,
        title: `${agencyName}: revisão em ${gate.stepName}`,
        description: preview,
        metadata: {
          taskId,
          agencyId: agencyId ?? task?.agencyId ?? null,
          agencyName,
          stepId: gate.stepId,
          stepName: gate.stepName,
          projectId: task?.projectId ?? task?.agency?.projectId ?? null,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to create human gate notification for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async createTaskCompletedNotification(taskId: string): Promise<void> {
    if (!this.createNotificationUseCase) return;

    try {
      const task = this.taskRepository ? await this.taskRepository.findById(taskId) : null;
      await this.createNotificationUseCase.execute({
        type: NotificationType.TASK_COMPLETED,
        title: 'Task concluída',
        metadata: {
          taskId,
          agencyId: task?.agencyId ?? null,
          projectId: task?.projectId ?? task?.agency?.projectId ?? null,
        },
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

      // Curator output can contain private captured evidence. Notifications are
      // a general-purpose surface, not an authorized evidence reader.
      const outputSummary = task?.triggerExecution?.curation ? null : task?.output ? truncateText(task.output, OUTPUT_SUMMARY_MAX_LEN) : null;

      await this.createNotificationUseCase.execute({
        type: NotificationType.AGENCY_COMPLETED,
        title: `${agencyName} concluída`,
        description: outputSummary,
        metadata: {
          taskId,
          agencyId: task?.agencyId ?? null,
          agencyName,
          projectId: task?.projectId ?? task?.agency?.projectId ?? null,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to create agency completion notification for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async createAgencyFailedNotification(taskId: string): Promise<void> {
    if (!this.createNotificationUseCase) return;

    try {
      const task = this.taskRepository ? await this.taskRepository.findById(taskId) : null;
      const agencyName = task?.agency?.name ?? 'Line';
      const outputSummary = task?.triggerExecution?.curation ? null : task?.output ? truncateText(task.output, OUTPUT_SUMMARY_MAX_LEN) : null;

      await this.createNotificationUseCase.execute({
        type: NotificationType.AGENCY_FAILED,
        title: `${agencyName} falhou`,
        description: outputSummary,
        metadata: {
          taskId,
          agencyId: task?.agencyId ?? null,
          agencyName,
          projectId: task?.projectId ?? task?.agency?.projectId ?? null,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to create agency failed notification for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async createTaskFailedNotification(taskId: string): Promise<void> {
    if (!this.createNotificationUseCase) return;

    try {
      const task = this.taskRepository ? await this.taskRepository.findById(taskId) : null;
      await this.createNotificationUseCase.execute({
        type: NotificationType.TASK_FAILED,
        title: 'Task falhou',
        metadata: {
          taskId,
          agencyId: task?.agencyId ?? null,
          projectId: task?.projectId ?? task?.agency?.projectId ?? null,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to create failed notification for task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
