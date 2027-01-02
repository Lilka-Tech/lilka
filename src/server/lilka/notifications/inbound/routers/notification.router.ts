import { Optional } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';
import { ActiveNotificationContextService } from '../../domain/services/active-notification-context.service';
import { CountUnreadNotificationsUseCase } from '../../domain/use-cases/count-unread-notifications.use-case';
import { GetNotificationPreferencesUseCase } from '../../domain/use-cases/get-notification-preferences.use-case';
import { MarkAllNotificationsReadUseCase } from '../../domain/use-cases/mark-all-notifications-read.use-case';
import { MarkConversationNotificationsReadUseCase } from '../../domain/use-cases/mark-conversation-notifications-read.use-case';
import { MarkNotificationReadUseCase } from '../../domain/use-cases/mark-notification-read.use-case';
import { QueryNotificationsUseCase } from '../../domain/use-cases/query-notifications.use-case';
import { QueryProjectActivityUseCase } from '../../domain/use-cases/query-project-activity.use-case';
import { UpdateNotificationPreferencesUseCase } from '../../domain/use-cases/update-notification-preferences.use-case';

const QueryNotificationsInput = z.object({
  unreadOnly: z.boolean().optional(),
  limit: z.number().optional(),
});

const MarkAsReadInput = z.object({ id: z.string() });
const MarkConversationAsReadInput = z.object({ conversationId: z.string() });
const ReportActiveContextInput = z.object({
  projectId: z.string().nullable(),
  conversationId: z.string().nullable(),
  focused: z.boolean(),
});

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

const ProjectActivityOutput = z.object({
  unreadTotal: z.number(),
  projects: z.array(
    z.object({
      projectId: z.string(),
      runningConversations: z.number(),
      runningTasks: z.number(),
      unreadCount: z.number(),
    }),
  ),
});

const PreferencesSchema = z.object({
  id: z.string(),
  taskCompleted: z.boolean(),
  taskFailed: z.boolean(),
  triggerFailed: z.boolean(),
  agentMessage: z.boolean(),
  conversationReply: z.boolean(),
  needsAttention: z.boolean(),
  evalProposal: z.boolean(),
  autoApplyEvalPolicy: z.nativeEnum(AutoApplyEvalPolicy),
  agencyCompleted: z.boolean(),
  agencyFailed: z.boolean(),
});

const UpdatePreferencesInput = z.object({
  taskCompleted: z.boolean().optional(),
  taskFailed: z.boolean().optional(),
  triggerFailed: z.boolean().optional(),
  agentMessage: z.boolean().optional(),
  conversationReply: z.boolean().optional(),
  needsAttention: z.boolean().optional(),
  evalProposal: z.boolean().optional(),
  autoApplyEvalPolicy: z.nativeEnum(AutoApplyEvalPolicy).optional(),
  agencyCompleted: z.boolean().optional(),
  agencyFailed: z.boolean().optional(),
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
    @Optional() private readonly markConversationReadUseCase?: MarkConversationNotificationsReadUseCase,
    @Optional() private readonly queryProjectActivityUseCase?: QueryProjectActivityUseCase,
    @Optional() private readonly activeContextService?: ActiveNotificationContextService,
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

  @Query({ output: ProjectActivityOutput })
  async queryProjectActivity() {
    if (!this.queryProjectActivityUseCase) return { unreadTotal: 0, projects: [] };
    return this.queryProjectActivityUseCase.execute();
  }

  @Mutation({ input: MarkAsReadInput, output: SuccessOutput })
  async markAsRead(@Input() input: z.infer<typeof MarkAsReadInput>) {
    await this.markAsReadUseCase.execute(input.id);
    return { success: true };
  }

  @Mutation({ input: MarkConversationAsReadInput, output: SuccessOutput })
  async markConversationAsRead(@Input() input: z.infer<typeof MarkConversationAsReadInput>) {
    await this.markConversationReadUseCase?.execute(input.conversationId);
    return { success: true };
  }

  @Mutation({ input: ReportActiveContextInput, output: SuccessOutput })
  async reportActiveContext(@Input() input: z.infer<typeof ReportActiveContextInput>) {
    this.activeContextService?.update(input);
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
