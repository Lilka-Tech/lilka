import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationNotificationListenerService } from './application/services/conversation-notification-listener.service';
import { NotificationEntity } from './domain/entities/notification.entity';
import { NotificationPreferencesEntity } from './domain/entities/notification-preferences.entity';
import { NotificationRepository } from './domain/repositories/notification.repository';
import { ActiveNotificationContextService } from './domain/services/active-notification-context.service';
import { CountUnreadNotificationsUseCase } from './domain/use-cases/count-unread-notifications.use-case';
import { CreateNotificationUseCase } from './domain/use-cases/create-notification.use-case';
import { GetNotificationPreferencesUseCase } from './domain/use-cases/get-notification-preferences.use-case';
import { MarkAllNotificationsReadUseCase } from './domain/use-cases/mark-all-notifications-read.use-case';
import { MarkConversationNotificationsReadUseCase } from './domain/use-cases/mark-conversation-notifications-read.use-case';
import { MarkNotificationReadUseCase } from './domain/use-cases/mark-notification-read.use-case';
import { QueryNotificationsUseCase } from './domain/use-cases/query-notifications.use-case';
import { QueryProjectActivityUseCase } from './domain/use-cases/query-project-activity.use-case';
import { UpdateNotificationPreferencesUseCase } from './domain/use-cases/update-notification-preferences.use-case';
import { NotificationRouter } from './inbound/routers/notification.router';

@Module({
  imports: [TypeOrmModule.forFeature([NotificationEntity, NotificationPreferencesEntity])],
  providers: [
    NotificationRouter,
    NotificationRepository,
    ActiveNotificationContextService,
    ConversationNotificationListenerService,
    CreateNotificationUseCase,
    QueryNotificationsUseCase,
    QueryProjectActivityUseCase,
    MarkNotificationReadUseCase,
    MarkConversationNotificationsReadUseCase,
    MarkAllNotificationsReadUseCase,
    CountUnreadNotificationsUseCase,
    GetNotificationPreferencesUseCase,
    UpdateNotificationPreferencesUseCase,
  ],
  exports: [
    CreateNotificationUseCase,
    CountUnreadNotificationsUseCase,
    GetNotificationPreferencesUseCase,
    QueryNotificationsUseCase,
    QueryProjectActivityUseCase,
    MarkConversationNotificationsReadUseCase,
    ActiveNotificationContextService,
  ],
})
export class NotificationsModule {}
