import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgencyVersionsModule } from '@/server/lilka/agency-versions/agency-versions.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { UserProfileEntity } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';
import { AgencyContract } from './domain/contracts/agency.contract';
import { AgencyVersionQueryContract } from './domain/contracts/agency-version-query.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { MessageContract } from './domain/contracts/message.contract';
import { TaskProgressSerializerContract } from './domain/contracts/task-progress-serializer.contract';
import { TaskServiceContract } from './domain/contracts/task-service.contract';
import { UserProfileQueryContract } from './domain/contracts/user-profile-query.contract';
import { TaskEntity } from './domain/entities/task.entity';
import { TaskRepository } from './domain/repositories/task.repository';
import { TaskAbortRegistryService } from './domain/services/task-abort-registry.service';
import { TaskBootstrapService } from './domain/services/task-bootstrap.service';
import { TaskDependencyService } from './domain/services/task-dependency.service';
import { TaskStreamService } from './domain/services/task-stream.service';
import { QualityGateEvaluator } from './domain/services/quality-gate-evaluator.service';
import { StepPreparationService } from './domain/services/step-preparation.service';
import { StepRunner } from './domain/services/step-runner.service';
import { StepStateManager } from './domain/services/step-state-manager.service';
import { TaskCancellationHandler } from './domain/services/task-cancellation-handler.service';
import { TaskProgressPublisher } from './domain/services/task-progress-publisher.service';
import { CancelTaskUseCase } from './domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from './domain/use-cases/create-task.use-case';
import { CreateTasksUseCase } from './domain/use-cases/create-tasks.use-case';
import { DeleteTaskUseCase } from './domain/use-cases/delete-task.use-case';
import { ExecuteTaskUseCase } from './domain/use-cases/execute-task.use-case';
import { QueryAgentUsageUseCase } from './domain/use-cases/query-agent-usage.use-case';
import { QueryTaskByIdUseCase } from './domain/use-cases/query-task-by-id.use-case';
import { QueryTasksUseCase } from './domain/use-cases/query-tasks.use-case';
import { QueryTasksByAgencyUseCase } from './domain/use-cases/query-tasks-by-agency.use-case';
import { QueryTasksByStatusUseCase } from './domain/use-cases/query-tasks-by-status.use-case';
import { RetryTaskUseCase } from './domain/use-cases/retry-task.use-case';
import { UpdateTaskUseCase } from './domain/use-cases/update-task.use-case';
import { TaskFormatter } from './inbound/formatters/task.formatter';
import { TaskRouter } from './inbound/routers/task.router';
import { AgencyAdapter } from './outbound/adapters/agency.adapter';
import { AgencyVersionQueryAdapter } from './outbound/adapters/agency-version-query.adapter';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { MessageAdapter } from './outbound/adapters/message.adapter';
import { TaskAdapter } from './outbound/adapters/task.adapter';
import { TaskProgressSerializerAdapter } from './outbound/adapters/task-progress-serializer.adapter';
import { UserProfileQueryAdapter } from './outbound/adapters/user-profile-query.adapter';
import { TaskCompletedListener } from './outbound/listeners/task-completed.listener';
import { TaskProgressChunkMapper } from './outbound/mappers/task-progress-chunk.mapper';

@Module({
  imports: [TypeOrmModule.forFeature([TaskEntity, UserProfileEntity]), AgencyModule, AgencyVersionsModule, MessagesModule],

   providers: [
    TaskRouter,
    TaskFormatter,
    TaskAbortRegistryService,
    TaskDependencyService,
    ExecuteTaskUseCase,
    TaskRepository,
    TaskStreamService,
    QueryTasksUseCase,
    QueryTaskByIdUseCase,
    QueryTasksByAgencyUseCase,
    QueryTasksByStatusUseCase,
    QueryAgentUsageUseCase,
    CreateTaskUseCase,
    CreateTasksUseCase,
    UpdateTaskUseCase,
    DeleteTaskUseCase,
    RetryTaskUseCase,
    CancelTaskUseCase,
    TaskBootstrapService,
    TaskAdapter,
    TaskCompletedListener,
    TaskProgressChunkMapper,
    TaskProgressSerializerAdapter,
    AgencyVersionQueryAdapter,
    UserProfileQueryAdapter,
    QualityGateEvaluator,
    StepPreparationService,
    StepRunner,
    StepStateManager,
    TaskCancellationHandler,
    TaskProgressPublisher,
    {
      provide: TaskServiceContract,
      useClass: TaskAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: AgencyContract,
      useClass: AgencyAdapter,
    },
    {
      provide: MessageContract,
      useClass: MessageAdapter,
    },
    {
      provide: TaskProgressSerializerContract,
      useClass: TaskProgressSerializerAdapter,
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
  exports: [
    TaskStreamService,
    TaskAbortRegistryService,
    TaskRepository,
    ExecuteTaskUseCase,
    TaskServiceContract,
    QueryTasksUseCase,
    QueryTaskByIdUseCase,
    QueryTasksByAgencyUseCase,
    QueryTasksByStatusUseCase,
    QueryAgentUsageUseCase,
    CreateTaskUseCase,
    CreateTasksUseCase,
    UpdateTaskUseCase,
    DeleteTaskUseCase,
    RetryTaskUseCase,
    CancelTaskUseCase,
  ],
})
export class TasksModule {}
