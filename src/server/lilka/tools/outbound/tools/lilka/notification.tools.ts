import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { QueryNotificationsUseCase } from '@/server/lilka/notifications/domain/use-cases/query-notifications.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const NOTIFICATION_WORKSPACE_TOOL_NAMES = ['send_notification', 'query_notifications'] as const;

const AGENT_NOTIFICATION_TYPES = [
  NotificationType.AGENT_MESSAGE,
  NotificationType.IMPROVEMENT_PROPOSAL,
  NotificationType.AGENCY_COMPLETED,
] as const;

@Injectable()
export class NotificationTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly createNotificationUseCase: CreateNotificationUseCase,
    private readonly queryNotificationsUseCase: QueryNotificationsUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'send_notification',
        group: 'subagent',
        description:
          'Subagent-only tool. Send a user-facing notification to the Lilka inbox. ' +
          'Use when a subagent or team leader must proactively inform the user about completed work, insights, or improvement ideas.',
        parametersSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short notification headline shown in the inbox.' },
            description: { type: 'string', description: 'Optional longer body text (truncated in the inbox list).' },
            type: {
              type: 'string',
              enum: AGENT_NOTIFICATION_TYPES,
              description: 'Notification category. Defaults to agent_message.',
            },
            metadata: {
              type: 'object',
              description: 'Optional structured payload (e.g. agencyId, taskId, proposalId).',
            },
          },
          required: ['title'],
        },
        execute: async (input: {
          title: string;
          description?: string;
          type?: (typeof AGENT_NOTIFICATION_TYPES)[number];
          metadata?: Record<string, unknown>;
        }) => {
          const type = input.type ?? NotificationType.AGENT_MESSAGE;
          const notification = await this.createNotificationUseCase.execute({
            type,
            title: input.title,
            description: input.description ?? null,
            metadata: input.metadata ?? null,
          });

          if (!notification) {
            return WorkspaceToolResultHelper.fail({
              error: 'Notification was not created because this type is disabled in user preferences.',
              code: 'notification_disabled',
              cause: 'The user has turned off notifications for this category.',
              nextStep: 'Inform the user directly in chat or ask them to re-enable the preference in Inbox settings.',
            });
          }

          return WorkspaceToolResultHelper.build('notification', 'sent', {
            id: notification.id,
            name: notification.title,
            extra: { type: notification.type },
          });
        },
      },
      {
        name: 'query_notifications',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List notifications from the Lilka inbox. ' +
          'Use to inspect recent agent messages, improvement proposals, or agency completion alerts.',
        parametersSchema: {
          type: 'object',
          properties: {
            unreadOnly: { type: 'boolean', description: 'When true, return only unread notifications. Defaults to false.' },
            limit: { type: 'number', description: 'Max notifications to return. Defaults to 20, capped at 100.' },
          },
        },
        execute: async ({ unreadOnly = false, limit = 20 }: { unreadOnly?: boolean; limit?: number }) => {
          const boundedLimit = Math.max(1, Math.min(Math.floor(limit), 100));
          const notifications = await this.queryNotificationsUseCase.execute({ unreadOnly, limit: boundedLimit });
          return WorkspaceToolResultHelper.build('notifications', 'listed', {
            extra: {
              count: notifications.length,
              notifications: notifications.map((notification) => ({
                id: notification.id,
                type: notification.type,
                title: notification.title,
                description: notification.description,
                read: notification.read,
                metadata: notification.metadata,
                createdAt: notification.createdAt,
              })),
            },
          });
        },
      },
    ]);
  }
}
