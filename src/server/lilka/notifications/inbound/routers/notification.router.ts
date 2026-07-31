import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CountUnreadNotificationsUseCase } from '../../domain/use-cases/count-unread-notifications.use-case';
import { GetNotificationPreferencesUseCase } from '../../domain/use-cases/get-notification-preferences.use-case';
import { MarkAllNotificationsReadUseCase } from '../../domain/use-cases/mark-all-notifications-read.use-case';
import { MarkNotificationReadUseCase } from '../../domain/use-cases/mark-notification-read.use-case';
import { QueryNotificationsUseCase } from '../../domain/use-cases/query-notifications.use-case';
import { UpdateNotificationPreferencesUseCase } from '../../domain/use-cases/update-notification-preferences.use-case';

const QueryNotificationsInput = z.object({
  unreadOnly: z.boolean().optional(),
  limit: z.number().optional(),
});

const MarkAsReadInput = z.object({ id: z.string() });

const NotificationSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  read: z.boolean(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
});

const CountUnreadOutput = z.object({ count: z.number() });
const SuccessOutput = z.object({ success: z.boolean() });

const PreferencesSchema = z.object({
  id: z.string(),
  taskCompleted: z.boolean(),
  taskFailed: z.boolean(),
  triggerFailed: z.boolean(),
  agentMessage: z.boolean(),
  improvementProposal: z.boolean(),
  autoApplyImprovementProposals: z.boolean(),
  agencyCompleted: z.boolean(),
  taskReportReady: z.boolean(),
});

const UpdatePreferencesInput = z.object({
  taskCompleted: z.boolean().optional(),
  taskFailed: z.boolean().optional(),
  triggerFailed: z.boolean().optional(),
  agentMessage: z.boolean().optional(),
  improvementProposal: z.boolean().optional(),
  autoApplyImprovementProposals: z.boolean().optional(),
  agencyCompleted: z.boolean().optional(),
  taskReportReady: z.boolean().optional(),
});

@Router()
export class NotificationRouter {
  constructor(
    private readonly queryNotificationsUseCase: QueryNotificationsUseCase,
    private readonly countUnreadUseCase: CountUnreadNotificationsUseCase,
    private readonly markAsReadUseCase: MarkNotificationReadUseCase,
    private readonly markAllReadUseCase: MarkAllNotificationsReadUseCase,
    private readonly getPreferencesUseCase: GetNotificationPreferencesUseCase,
    private readonly updatePreferencesUseCase: UpdateNotificationPreferencesUseCase,
  ) {}

  @Query({ input: QueryNotificationsInput, output: z.array(NotificationSchema) })
  async queryNotifications(@Input() input: z.infer<typeof QueryNotificationsInput>) {
    return this.queryNotificationsUseCase.execute(input);
  }

  @Query({ output: CountUnreadOutput })
  async countUnread() {
    const count = await this.countUnreadUseCase.execute();
    return { count };
  }

  @Mutation({ input: MarkAsReadInput, output: SuccessOutput })
  async markAsRead(@Input() input: z.infer<typeof MarkAsReadInput>) {
    await this.markAsReadUseCase.execute(input.id);
    return { success: true };
  }

  @Mutation({ output: SuccessOutput })
  async markAllAsRead() {
    await this.markAllReadUseCase.execute();
    return { success: true };
  }

  @Query({ output: PreferencesSchema })
  async getPreferences() {
    return this.getPreferencesUseCase.execute();
  }

  @Mutation({ input: UpdatePreferencesInput, output: PreferencesSchema })
  async updatePreferences(@Input() input: z.infer<typeof UpdatePreferencesInput>) {
    return this.updatePreferencesUseCase.execute(input);
  }
}
