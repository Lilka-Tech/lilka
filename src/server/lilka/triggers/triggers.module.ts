import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { FileChangeHandlerContract } from '@/server/lilka/filesystem-watcher/domain/contracts/file-change-handler.contract';
import { FilesystemWatcherModule } from '@/server/lilka/filesystem-watcher/filesystem-watcher.module';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CronTickHandlerContract } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { SchedulerModule } from '@/server/lilka/scheduler/scheduler.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ConversationResumeContract } from './domain/contracts/conversation-resume.contract';
import { IdleTimerRegistryContract } from './domain/contracts/idle-timer-registry.contract';
import { IdleTimerTickHandlerContract } from './domain/contracts/idle-timer-tick-handler.contract';
import { TaskExecutionContract } from './domain/contracts/task-execution.contract';
import { TriggerRuntimeNotifierContract } from './domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from './domain/entities/trigger.entity';
import { TriggerRepository } from './domain/repositories/trigger.repository';
import { IdleTimerManagerService } from './domain/services/idle-timer-manager.service';
import { TriggerScopePolicyService } from './domain/services/trigger-scope-policy.service';
import { ChangeTriggerStatusUseCase } from './domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from './domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from './domain/use-cases/delete-trigger.use-case';
import { FireAgencyTaskCompleteTriggerUseCase } from './domain/use-cases/fire-agency-task-complete-trigger.use-case';
import { FireCronTriggerUseCase } from './domain/use-cases/fire-cron-trigger.use-case';
import { FireEventTriggerUseCase } from './domain/use-cases/fire-event-trigger.use-case';
import { FireFileWatchTriggerUseCase } from './domain/use-cases/fire-file-watch-trigger.use-case';
import { FireIdleTriggerUseCase } from './domain/use-cases/fire-idle-trigger.use-case';
import { QueryTriggerByIdUseCase } from './domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from './domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from './domain/use-cases/update-trigger.use-case';
import { TriggerRouter } from './inbound/routers/trigger.router';
import { TriggerScheduledAtMigrationSeed } from './outbound/seed/trigger-scheduled-at-migration.seed';
import { ConversationResumeAdapter } from './outbound/adapters/conversation-resume.adapter';
import { TaskExecutionAdapter } from './outbound/adapters/task-execution.adapter';
import { TriggerRuntimeRegistrationAdapter } from './outbound/adapters/trigger-runtime-registration.adapter';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([TriggerEntity, ProjectEntity, AgencyEntity, AgentEntity, ConversationEntity]),
    FilesystemWatcherModule,
    SchedulerModule,
    NotificationsModule,
    ConversationsModule,
  ],
  providers: [
    TriggerRouter,
    TriggerScheduledAtMigrationSeed,
    TriggerRepository,
    TriggerScopePolicyService,
    QueryTriggersUseCase,
    QueryTriggerByIdUseCase,
    CreateTriggerUseCase,
    UpdateTriggerUseCase,
    DeleteTriggerUseCase,
    ChangeTriggerStatusUseCase,
    FireFileWatchTriggerUseCase,
    FireCronTriggerUseCase,
    FireEventTriggerUseCase,
    FireIdleTriggerUseCase,
    FireAgencyTaskCompleteTriggerUseCase,
    IdleTimerManagerService,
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
      provide: IdleTimerRegistryContract,
      useExisting: IdleTimerManagerService,
    },
    {
      provide: IdleTimerTickHandlerContract,
      useExisting: FireIdleTriggerUseCase,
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
    FireAgencyTaskCompleteTriggerUseCase,
    IdleTimerRegistryContract,
    FileChangeHandlerContract,
    CronTickHandlerContract,
    TriggerRuntimeRegistrationAdapter,
    TriggerRuntimeNotifierContract,
  ],
})
export class TriggersModule {}
