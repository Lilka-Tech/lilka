import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CronTickHandlerContract } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { SchedulerModule } from '@/server/lilka/scheduler/scheduler.module';
import { FileChangeHandlerContract } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/file-change-handler.contract';
import { PersistentFolderWatchContract } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/persistent-folder-watch.contract';
import { PersistentWatchRegistryContract } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/persistent-watch-registry.contract';
import { SyncWatchContract } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/sync-watch.contract';
import { FilesystemWatcherEntity } from '@/server/lilka/triggers/domain/filesystem-watcher/entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from '@/server/lilka/triggers/domain/filesystem-watcher/repositories/filesystem-watcher.repository';
import { PersistentWatchManagerService } from '@/server/lilka/triggers/domain/filesystem-watcher/services/persistent-watch-manager.service';
import { CreateWatcherUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/create-watcher.use-case';
import { DeleteWatcherUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/delete-watcher.use-case';
import { QueryWatcherByIdUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/query-watcher-by-id.use-case';
import { QueryWatchersUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/query-watchers.use-case';
import { RegisterPersistentWatchUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/register-persistent-watch.use-case';
import { SubscribeFolderChangesUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/sync-watch-folder.use-case';
import { UnregisterPersistentWatchUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/unregister-persistent-watch.use-case';
import { UpdatePersistentWatchUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/update-persistent-watch.use-case';
import { UpdateWatcherUseCase } from '@/server/lilka/triggers/domain/filesystem-watcher/use-cases/update-watcher.use-case';
import { FilesystemWatcherRouter } from '@/server/lilka/triggers/outbound/filesystem-watcher/inbound/routers/filesystem-watcher.router';
import { ChokidarPersistentWatchAdapter } from '@/server/lilka/triggers/outbound/filesystem-watcher/outbound/adapters/chokidar-persistent-watch.adapter';
import { NodeFsSyncWatchAdapter } from '@/server/lilka/triggers/outbound/filesystem-watcher/outbound/adapters/node-fs-sync-watch.adapter';
import { NotificationsModule } from '../notifications/notifications.module';
import { DotAgentsTriggerPackLoaderService } from './application/services/dotagents-trigger-pack-loader.service';
import { ConversationResumeContract } from './domain/contracts/conversation-resume.contract';
import { EvalTriggerDispatchRegistry } from './domain/contracts/eval-trigger-dispatch.contract';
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
import { ConversationResumeAdapter } from './outbound/adapters/conversation-resume.adapter';
import { TaskExecutionAdapter } from './outbound/adapters/task-execution.adapter';
import { TriggerRuntimeRegistrationAdapter } from './outbound/adapters/trigger-runtime-registration.adapter';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([TriggerEntity, ProjectEntity, AgencyEntity, AgentEntity, ConversationEntity, FilesystemWatcherEntity]),
    SchedulerModule,
    NotificationsModule,
    ConversationsModule,
  ],
  providers: [
    TriggerRouter,
    TriggerRepository,
    FilesystemWatcherRouter,
    FilesystemWatcherRepository,
    QueryWatchersUseCase,
    QueryWatcherByIdUseCase,
    CreateWatcherUseCase,
    UpdateWatcherUseCase,
    DeleteWatcherUseCase,
    SubscribeFolderChangesUseCase,
    ChokidarPersistentWatchAdapter,
    PersistentWatchManagerService,
    RegisterPersistentWatchUseCase,
    UpdatePersistentWatchUseCase,
    UnregisterPersistentWatchUseCase,
    { provide: SyncWatchContract, useClass: NodeFsSyncWatchAdapter },
    { provide: PersistentFolderWatchContract, useExisting: ChokidarPersistentWatchAdapter },
    { provide: PersistentWatchRegistryContract, useExisting: PersistentWatchManagerService },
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
    DotAgentsTriggerPackLoaderService,
    EvalTriggerDispatchRegistry,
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
    ConversationResumeContract,
    IdleTimerRegistryContract,
    FileChangeHandlerContract,
    CronTickHandlerContract,
    TriggerRuntimeRegistrationAdapter,
    TriggerRuntimeNotifierContract,
    DotAgentsTriggerPackLoaderService,
    EvalTriggerDispatchRegistry,
    PersistentWatchRegistryContract,
    SyncWatchContract,
    FilesystemWatcherRouter,
  ],
})
export class TriggersModule {}
