import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileChangeHandlerContract } from '@/server/lilka/filesystem-watcher/domain/contracts/file-change-handler.contract';
import { FilesystemWatcherModule } from '@/server/lilka/filesystem-watcher/filesystem-watcher.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { CronTickHandlerContract } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { SchedulerModule } from '@/server/lilka/scheduler/scheduler.module';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { TaskExecutionContract } from './domain/contracts/task-execution.contract';
import { ConversationResumeContract } from './domain/contracts/conversation-resume.contract';
import { TriggerRuntimeNotifierContract } from './domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from './domain/entities/trigger.entity';
import { TriggerRepository } from './domain/repositories/trigger.repository';
import { ChangeTriggerStatusUseCase } from './domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from './domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from './domain/use-cases/delete-trigger.use-case';
import { FireCronTriggerUseCase } from './domain/use-cases/fire-cron-trigger.use-case';
import { FireEventTriggerUseCase } from './domain/use-cases/fire-event-trigger.use-case';
import { FireFileWatchTriggerUseCase } from './domain/use-cases/fire-file-watch-trigger.use-case';
import { QueryTriggerByIdUseCase } from './domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from './domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from './domain/use-cases/update-trigger.use-case';
import { TriggerRouter } from './inbound/routers/trigger.router';
import { TaskExecutionAdapter } from './outbound/adapters/task-execution.adapter';
import { ConversationResumeAdapter } from './outbound/adapters/conversation-resume.adapter';
import { TriggerRuntimeRegistrationAdapter } from './outbound/adapters/trigger-runtime-registration.adapter';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([TriggerEntity]), TasksModule, FilesystemWatcherModule, SchedulerModule, NotificationsModule, MessagesModule, ConversationsModule],
  providers: [
    TriggerRouter,
    TriggerRepository,
    QueryTriggersUseCase,
    QueryTriggerByIdUseCase,
    CreateTriggerUseCase,
    UpdateTriggerUseCase,
    DeleteTriggerUseCase,
    ChangeTriggerStatusUseCase,
    FireFileWatchTriggerUseCase,
    FireCronTriggerUseCase,
    FireEventTriggerUseCase,
    TriggerRuntimeRegistrationAdapter,
    TaskExecutionAdapter,
    ConversationResumeAdapter,
    {
      provide: TriggerRuntimeNotifierContract,
      useExisting: TriggerRuntimeRegistrationAdapter,
    },
    {
      provide: TaskExecutionContract,
      useClass: TaskExecutionAdapter,
    },
    {
      provide: ConversationResumeContract,
      useClass: ConversationResumeAdapter,
    },
    {
      provide: FileChangeHandlerContract,
      useExisting: FireFileWatchTriggerUseCase,
    },
    {
      provide: CronTickHandlerContract,
      useExisting: FireCronTriggerUseCase,
    },
  ],
  exports: [
    QueryTriggersUseCase,
    CreateTriggerUseCase,
    UpdateTriggerUseCase,
    DeleteTriggerUseCase,
    ChangeTriggerStatusUseCase,
    FireEventTriggerUseCase,
    FileChangeHandlerContract,
    CronTickHandlerContract,
  ],
})
export class TriggersModule {}
