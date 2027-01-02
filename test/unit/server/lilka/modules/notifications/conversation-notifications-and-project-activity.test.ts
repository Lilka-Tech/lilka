import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationNotificationListenerService } from '@/server/lilka/notifications/application/services/conversation-notification-listener.service';
import { NotificationEntity } from '@/server/lilka/notifications/domain/entities/notification.entity';
import { NotificationPreferencesEntity } from '@/server/lilka/notifications/domain/entities/notification-preferences.entity';
import { NotificationRepository } from '@/server/lilka/notifications/domain/repositories/notification.repository';
import { ActiveNotificationContextService } from '@/server/lilka/notifications/domain/services/active-notification-context.service';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { GetNotificationPreferencesUseCase } from '@/server/lilka/notifications/domain/use-cases/get-notification-preferences.use-case';
import { MarkConversationNotificationsReadUseCase } from '@/server/lilka/notifications/domain/use-cases/mark-conversation-notifications-read.use-case';
import { QueryProjectActivityUseCase } from '@/server/lilka/notifications/domain/use-cases/query-project-activity.use-case';
import { UpdateNotificationPreferencesUseCase } from '@/server/lilka/notifications/domain/use-cases/update-notification-preferences.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskLifecycleNotifierAdapter } from '@/server/lilka/tasks/outbound/adapters/task-lifecycle-notifier.adapter';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { ConversationRunSettlementBus } from '@/server/shared/modules/runtime/conversation-run-settlement.bus';
import type { UUID } from '@/server/shared/types/uuid';

const silentLogger = {
  info: () => undefined,
  debug: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as any;

describe('Cross-project conversation notifications, activity indicators, and preferences', () => {
  let ds: DataSource;
  let notificationRepo: NotificationRepository;
  let getPrefs: GetNotificationPreferencesUseCase;
  let updatePrefs: UpdateNotificationPreferencesUseCase;
  let createNotification: CreateNotificationUseCase;
  let markConversationRead: MarkConversationNotificationsReadUseCase;
  let activeContext: ActiveNotificationContextService;
  let settlementBus: ConversationRunSettlementBus;
  let listener: ConversationNotificationListenerService;
  let projectActivity: QueryProjectActivityUseCase;

  beforeEach(async () => {
    ds = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [path.join(process.cwd(), 'src/server/lilka/**/*.entity.ts')],
      synchronize: true,
    });
    await ds.initialize();

    notificationRepo = new NotificationRepository(ds.getRepository(NotificationEntity), silentLogger);
    getPrefs = new GetNotificationPreferencesUseCase(ds.getRepository(NotificationPreferencesEntity));
    updatePrefs = new UpdateNotificationPreferencesUseCase(ds.getRepository(NotificationPreferencesEntity), getPrefs);
    createNotification = new CreateNotificationUseCase(notificationRepo, getPrefs);
    markConversationRead = new MarkConversationNotificationsReadUseCase(notificationRepo);
    activeContext = new ActiveNotificationContextService();
    settlementBus = new ConversationRunSettlementBus();
    listener = new ConversationNotificationListenerService(createNotification, notificationRepo, activeContext, settlementBus, ds, silentLogger);
    projectActivity = new QueryProjectActivityUseCase(notificationRepo, settlementBus, ds);
  });

  afterEach(async () => {
    listener?.onModuleDestroy();
    if (ds?.isInitialized) await ds.destroy();
  });

  it('creates an unread notification when an agent finishes in another project, reflects it in project activity, and clears it when opened', async () => {
    const projectLilka = await ds.getRepository(ProjectEntity).save(ds.getRepository(ProjectEntity).create({ name: 'Lilka' }));
    const projectTw = await ds.getRepository(ProjectEntity).save(ds.getRepository(ProjectEntity).create({ name: 'TW' }));

    const convLilka = await ds.getRepository(ConversationEntity).save(
      ds.getRepository(ConversationEntity).create({
        title: 'Refactor notifications',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId: projectLilka.id as UUID,
        targetName: 'Architect',
      }),
    );
    const convTw = await ds.getRepository(ConversationEntity).save(
      ds.getRepository(ConversationEntity).create({
        title: 'Investigate billing bug',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId: projectTw.id as UUID,
        targetName: 'Backend Engineer',
      }),
    );

    await ds.getRepository(MessageEntity).save(
      ds.getRepository(MessageEntity).create({
        conversationId: convTw.id,
        role: MessageRole.ASSISTANT,
        content: [{ type: 'text', text: 'Root cause confirmed in invoice reconciliation.' }] as any,
      }),
    );

    // User is actively looking at Lilka's conversation while TW's agent is running.
    activeContext.update({ projectId: projectLilka.id, conversationId: convLilka.id, focused: true });
    settlementBus.markRunActive('run-tw-1', convTw.id);

    const whileRunning = await projectActivity.execute();
    expect(whileRunning.unreadTotal).toBe(0);
    expect(whileRunning.projects).toEqual([{ projectId: projectTw.id, runningConversations: 1, runningTasks: 0, unreadCount: 0 }]);

    // TW's agent finishes its turn while user is still in Lilka.
    settlementBus.markRunInactive('run-tw-1');
    await listener.handleRunSettled({
      conversationId: convTw.id,
      runId: 'run-tw-1',
      status: 'completed',
      toolActivity: true,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });

    const allNotifications = await notificationRepo.findAll({ limit: 10 });
    expect(allNotifications).toHaveLength(1);
    expect(allNotifications[0]?.type).toBe(NotificationType.CONVERSATION_REPLY);
    expect(allNotifications[0]?.title).toBe('Investigate billing bug');
    expect(allNotifications[0]?.description).toContain('Root cause confirmed');
    expect(allNotifications[0]?.metadata).toMatchObject({
      projectId: projectTw.id,
      projectName: 'TW',
      conversationId: convTw.id,
      runId: 'run-tw-1',
    });

    const afterFinished = await projectActivity.execute();
    expect(afterFinished.unreadTotal).toBe(1);
    expect(afterFinished.projects).toEqual([{ projectId: projectTw.id, runningConversations: 0, runningTasks: 0, unreadCount: 1 }]);

    // Opening TW's conversation automatically marks the notification read and clears the project indicator.
    await markConversationRead.execute(convTw.id);

    const afterOpened = await projectActivity.execute();
    expect(afterOpened.unreadTotal).toBe(0);
    expect(afterOpened.projects).toEqual([]);
  });

  it('does not create an unread reply notification when the user is already viewing that conversation', async () => {
    const projectLilka = await ds.getRepository(ProjectEntity).save(ds.getRepository(ProjectEntity).create({ name: 'Lilka' }));
    const convLilka = await ds.getRepository(ConversationEntity).save(
      ds.getRepository(ConversationEntity).create({
        title: 'Active thread',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId: projectLilka.id as UUID,
      }),
    );

    activeContext.update({ projectId: projectLilka.id, conversationId: convLilka.id, focused: true });
    await listener.handleRunSettled({
      conversationId: convLilka.id,
      runId: 'run-active-1',
      status: 'completed',
      toolActivity: false,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });

    expect(await notificationRepo.countUnread()).toBe(0);
  });

  it('persists and respects the new notification preference toggles (conversationReply, needsAttention, agencyFailed)', async () => {
    const projectTw = await ds.getRepository(ProjectEntity).save(ds.getRepository(ProjectEntity).create({ name: 'TW' }));
    const convTw = await ds.getRepository(ConversationEntity).save(
      ds.getRepository(ConversationEntity).create({
        title: 'Approval check',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId: projectTw.id as UUID,
      }),
    );

    const updated = await updatePrefs.execute({
      conversationReply: false,
      needsAttention: false,
      agencyFailed: false,
    });
    expect(updated.conversationReply).toBe(false);
    expect(updated.needsAttention).toBe(false);
    expect(updated.agencyFailed).toBe(false);

    // Reload from SQLite to confirm persistence.
    const reloaded = await getPrefs.execute();
    expect(reloaded.conversationReply).toBe(false);
    expect(reloaded.needsAttention).toBe(false);
    expect(reloaded.agencyFailed).toBe(false);

    // Disabled toggles suppress notifications.
    await listener.handleRunSettled({
      conversationId: convTw.id,
      runId: 'run-suppressed',
      status: 'completed',
      toolActivity: false,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });
    await listener.handleAttentionNeeded({
      conversationId: convTw.id,
      runId: 'run-suppressed',
      reason: 'approval',
      title: 'Approve command',
    });

    const notifier = new TaskLifecycleNotifierAdapter(silentLogger, createNotification, {
      findById: async () => ({ id: 't-1', agencyId: 'ag-1', projectId: projectTw.id, agency: { name: 'Deploy Line', projectId: projectTw.id } }),
    } as any);
    await notifier.notifyFailed('t-1', 'ag-1');
    expect(await notificationRepo.countUnread()).toBe(0);

    // Re-enabling toggles allows notifications to be persisted.
    await updatePrefs.execute({ needsAttention: true, agencyFailed: true });
    await listener.handleAttentionNeeded({
      conversationId: convTw.id,
      runId: 'run-enabled',
      reason: 'approval',
      title: 'Approve deployment',
    });
    await notifier.notifyFailed('t-2', 'ag-1');

    const notifications = await notificationRepo.findAll({ limit: 10 });
    expect(notifications.map((n) => n.type).sort()).toEqual([NotificationType.AGENCY_FAILED, NotificationType.NEEDS_ATTENTION]);
  });

  it('tracks running tasks separately from unread notifications in project activity', async () => {
    const projectTw = await ds.getRepository(ProjectEntity).save(ds.getRepository(ProjectEntity).create({ name: 'TW' }));
    await ds.getRepository(TaskEntity).save(
      ds.getRepository(TaskEntity).create({
        title: 'Run CI checks',
        input: 'Run checks',
        status: TaskStatus.RUNNING,
        projectId: projectTw.id,
      }),
    );

    const activity = await projectActivity.execute();
    expect(activity.unreadTotal).toBe(0);
    expect(activity.projects).toEqual([{ projectId: projectTw.id, runningConversations: 0, runningTasks: 1, unreadCount: 0 }]);
  });
});
