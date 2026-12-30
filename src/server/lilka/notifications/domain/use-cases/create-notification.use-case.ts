import { Injectable } from '@nestjs/common';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import type { NotificationEntity } from '../entities/notification.entity';
import type { NotificationPreferencesEntity } from '../entities/notification-preferences.entity';
import { NotificationRepository } from '../repositories/notification.repository';
import { GetNotificationPreferencesUseCase } from './get-notification-preferences.use-case';

@Injectable()
export class CreateNotificationUseCase {
  constructor(
    private readonly repository: NotificationRepository,
    private readonly getPreferences: GetNotificationPreferencesUseCase,
  ) {}

  async execute(data: {
    type: NotificationType;
    title: string;
    description?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<NotificationEntity | null> {
    const prefs = await this.getPreferences.execute();
    const typeEnabled = this.isTypeEnabled(prefs, data.type);
    if (!typeEnabled) return null;

    return this.repository.create(data);
  }

  private isTypeEnabled(prefs: NotificationPreferencesEntity, type: NotificationType): boolean {
    const map: Record<NotificationType, boolean> = {
      [NotificationType.TASK_COMPLETED]: prefs.taskCompleted,
      [NotificationType.TASK_FAILED]: prefs.taskFailed,
      [NotificationType.TRIGGER_FAILED]: prefs.triggerFailed,
      [NotificationType.AGENT_MESSAGE]: prefs.agentMessage,
      [NotificationType.CONVERSATION_REPLY]: prefs.conversationReply ?? true,
      [NotificationType.NEEDS_ATTENTION]: prefs.needsAttention ?? true,
      [NotificationType.EVAL_PROPOSAL]: prefs.evalProposal,
      [NotificationType.EVAL_AWAITING_APPROVAL]: true, // Always notify — approval requests are critical for admins
      [NotificationType.EVAL_RUN_FAILED]: prefs.triggerFailed,
      [NotificationType.AGENCY_COMPLETED]: prefs.agencyCompleted,
      [NotificationType.AGENCY_FAILED]: prefs.agencyFailed ?? true,
      [NotificationType.HUMAN_GATE_PENDING]: prefs.needsAttention ?? true,
      [NotificationType.TASK_REPORT_READY]: prefs.taskReportReady,
    };
    return map[type] ?? true;
  }
}
