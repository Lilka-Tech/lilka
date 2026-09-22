import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyCoreModule } from '@/server/lilka/agencies/agencies-core.module';
import { AgencyVersionsModule } from '@/server/lilka/agency-versions/agency-versions.module';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { NotificationsModule } from '@/server/lilka/notifications/notifications.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TaskCommentsModule } from '@/server/lilka/task-comments/task-comments.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { WorktreesModule } from '@/server/lilka/worktrees/worktrees.module';
import { AiPort, OAUTH_PROVIDER_ADAPTER } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';

import { AgencyContract } from './domain/contracts/agency.contract';
import { AgencyVersionQueryContract } from './domain/contracts/agency-version-query.contract';
import { CloudPlatformContract } from './domain/contracts/cloud-platform.contract';
import { MessageContract } from './domain/contracts/message.contract';
import { MessageQueryContract } from './domain/contracts/message-query.contract';
import { TaskLifecycleNotifierContract } from './domain/contracts/task-lifecycle-notifier.contract';
import { UserProfileQueryContract } from './domain/contracts/user-profile-query.contract';
import { TaskEntity } from './domain/entities/task.entity';
import { TaskRepository } from './domain/repositories/task.repository';
import { CommandTaskValidationService } from './domain/services/command-task-validation.service';
import { QualityGateEvaluator } from './domain/services/quality-gate-evaluator.service';
import { StepPreparationService } from './domain/services/step-preparation.service';
import { StepStateManager } from './domain/services/step-state-manager.service';
import { TaskAbortRegistryService } from './domain/services/task-abort-registry.service';
import { TaskBootstrapService } from './domain/services/task-bootstrap.service';
import { TaskCancellationHandler } from './domain/services/task-cancellation-handler.service';
import { TaskDependencyService } from './domain/services/task-dependency.service';
import { TaskExecutionEventMapper } from './domain/services/task-execution-event-mapper.service';
import { TaskExecutionRecoveryService } from './domain/services/task-execution-recovery.service';
import { TaskExecutionSubscribeGuardService } from './domain/services/task-execution-subscribe-guard.service';
import { TaskExecutionVenueService } from './domain/services/task-execution-venue.service';
import { TaskLiveEventService } from './domain/services/task-live-event.service';
import { TaskProgressPublisher } from './domain/services/task-progress-publisher.service';
import { TaskStepTraversalService } from './domain/services/task-step-traversal.service';
import { TaskTerminalService } from './domain/services/task-terminal.service';
import { CancelTaskUseCase } from './domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from './domain/use-cases/create-task.use-case';
import { CreateTasksUseCase } from './domain/use-cases/create-tasks.use-case';
import { DeleteTaskUseCase } from './domain/use-cases/delete-task.use-case';
import { ExecuteTaskUseCase } from './domain/use-cases/execute-task.use-case';
import { QueryAgentUsageUseCase } from './domain/use-cases/query-agent-usage.use-case';
import { QueryAnalyticsDashboardUseCase } from './domain/use-cases/query-analytics-dashboard.use-case';
import { QueryTaskByIdUseCase } from './domain/use-cases/query-task-by-id.use-case';
import { QueryTaskExecutionTimelineUseCase } from './domain/use-cases/query-task-execution-timeline.use-case';
import { QueryTasksUseCase } from './domain/use-cases/query-tasks.use-case';
import { QueryTasksByAgencyUseCase } from './domain/use-cases/query-tasks-by-agency.use-case';
import { QueryTasksByStatusUseCase } from './domain/use-cases/query-tasks-by-status.use-case';
import { RetryTaskUseCase } from './domain/use-cases/retry-task.use-case';
import { StartCloudAgencyTaskUseCase } from './domain/use-cases/start-cloud-agency-task.use-case';
import { UpdateTaskUseCase } from './domain/use-cases/update-task.use-case';
import { TaskRouter } from './inbound/routers/task.router';
import { AgencyAdapter } from './outbound/adapters/agency.adapter';
import { AgencyVersionQueryAdapter } from './outbound/adapters/agency-version-query.adapter';
import { HttpCloudPlatformAdapter } from './outbound/adapters/http-cloud-platform.adapter';
import { MessageAdapter } from './outbound/adapters/message.adapter';
import { MessageQueryAdapter } from './outbound/adapters/message-query.adapter';
import { TaskRepositoryAdapter } from './outbound/adapters/task.repository.adapter';
import { TaskLifecycleNotifierAdapter } from './outbound/adapters/task-lifecycle-notifier.adapter';
import { UserProfileQueryAdapter } from './outbound/adapters/user-profile-query.adapter';
import { TaskArchivedAtMigrationSeed } from './outbound/seed/task-archived-at-migration.seed';
import { TaskTriggerExecutionMigrationSeed } from './outbound/seed/task-trigger-execution-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([TaskEntity, UserSettingsEntity, AgentEntity, ProjectEntity, CommandEntity]),
    AgencyCoreModule,
    AgencyVersionsModule,
    MessagesModule,
    NotificationsModule,
    OAuthConnectionsModule,
    ToolsModule,
    UserSettingsModule,
    StepsModule,
    ExecutionTracesModule,
    TaskCommentsModule,
    WorktreesModule,
  ],

  providers: [
    AiPort,
    CustomOpenAiCompatibleProviderFactory,
    { provide: OAUTH_PROVIDER_ADAPTER, useExisting: OAuthProviderAdapter },
    TaskRouter,
    CommandTaskValidationService,
    TaskAbortRegistryService,
    TaskDependencyService,
    ExecuteTaskUseCase,
    { provide: TaskRepository, useClass: TaskRepositoryAdapter },
    TaskLiveEventService,
    TaskTerminalService,
    TaskExecutionEventMapper,
    QueryTasksUseCase,
    QueryTaskByIdUseCase,
    QueryTaskExecutionTimelineUseCase,
    QueryTasksByAgencyUseCase,
    QueryTasksByStatusUseCase,
    QueryAgentUsageUseCase,
    QueryAnalyticsDashboardUseCase,
    CreateTaskUseCase,
    CreateTasksUseCase,
    StartCloudAgencyTaskUseCase,
    TaskExecutionVenueService,
    UpdateTaskUseCase,
    DeleteTaskUseCase,
    RetryTaskUseCase,
    CancelTaskUseCase,
    TaskBootstrapService,
    TaskExecutionRecoveryService,
    TaskExecutionSubscribeGuardService,
    TaskArchivedAtMigrationSeed,
    TaskTriggerExecutionMigrationSeed,

    AgencyVersionQueryAdapter,
    QualityGateEvaluator,
    StepPreparationService,
    TaskStepTraversalService,
    StepStateManager,
    TaskCancellationHandler,
    TaskProgressPublisher,
    {
      provide: TaskLifecycleNotifierContract,
      useClass: TaskLifecycleNotifierAdapter,
    },
    {
      provide: AgencyContract,
      useClass: AgencyAdapter,
    },
    {
      provide: CloudPlatformContract,
      useClass: HttpCloudPlatformAdapter,
    },
    {
      provide: MessageContract,
      useClass: MessageAdapter,
    },
    {
      provide: MessageQueryContract,
      useClass: MessageQueryAdapter,
    },
    {
      provide: AgencyVersionQueryContract,
      useClass: AgencyVersionQueryAdapter,
    },
    {
      provide: UserProfileQueryContract,
      useClass: UserProfileQueryAdapter,
    },
  ],
  exports: [TaskRepository, ExecuteTaskUseCase, CreateTaskUseCase],
})
export class TasksModule {}
