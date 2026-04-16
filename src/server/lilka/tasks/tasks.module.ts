import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgencyContract } from './domain/contracts/agency.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { MessageContract } from './domain/contracts/message.contract';
import { TaskProgressMapperContract } from './domain/contracts/task-progress-mapper.contract';
import { TaskServiceContract } from './domain/contracts/task-service.contract';
import { TaskEntity } from './domain/entities/task.entity';
import { TaskRepository } from './domain/repositories/task.repository';
import { TaskDependencyService } from './domain/services/task-dependency.service';
import { TaskExecutionService } from './domain/services/task-execution.service';
import { TaskStreamService } from './domain/services/task-stream.service';
import { CreateTaskUseCase } from './domain/use-cases/create-task.use-case';
import { CreateTasksUseCase } from './domain/use-cases/create-tasks.use-case';
import { DeleteTaskUseCase } from './domain/use-cases/delete-task.use-case';
import { QueryTaskByIdUseCase } from './domain/use-cases/query-task-by-id.use-case';
import { QueryTasksUseCase } from './domain/use-cases/query-tasks.use-case';
import { QueryTasksByAgencyUseCase } from './domain/use-cases/query-tasks-by-agency.use-case';
import { QueryTasksByStatusUseCase } from './domain/use-cases/query-tasks-by-status.use-case';
import { RetryTaskUseCase } from './domain/use-cases/retry-task.use-case';
import { UpdateTaskUseCase } from './domain/use-cases/update-task.use-case';
import { TaskFormatter } from './inbound/formatters/task.formatter';
import { TaskRouter } from './inbound/routers/task.router';
import { AgencyAdapter } from './outbound/adapters/agency.adapter';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { MessageAdapter } from './outbound/adapters/message.adapter';
import { TaskAdapter } from './outbound/adapters/task.adapter';
import { TaskCompletedListener } from './outbound/listeners/task-completed.listener';
import { TaskProgressChunkMapper } from './outbound/mappers/task-progress-chunk.mapper';

@Module({
  imports: [TypeOrmModule.forFeature([TaskEntity]), AgencyModule],

  providers: [
    TaskRouter,
    TaskFormatter,
    TaskDependencyService,
    TaskExecutionService,
    TaskRepository,
    TaskStreamService,
    QueryTasksUseCase,
    QueryTaskByIdUseCase,
    QueryTasksByAgencyUseCase,
    QueryTasksByStatusUseCase,
    CreateTaskUseCase,
    CreateTasksUseCase,
    UpdateTaskUseCase,
    DeleteTaskUseCase,
    RetryTaskUseCase,
    TaskAdapter,
    TaskCompletedListener,
    TaskProgressChunkMapper,
    {
      provide: TaskProgressMapperContract,
      useClass: TaskProgressChunkMapper,
    },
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
  ],
  exports: [
    TaskStreamService,
    TaskRepository,
    TaskExecutionService,
    TaskServiceContract,
    QueryTasksUseCase,
    QueryTaskByIdUseCase,
    QueryTasksByAgencyUseCase,
    QueryTasksByStatusUseCase,
    CreateTaskUseCase,
    CreateTasksUseCase,
    UpdateTaskUseCase,
    DeleteTaskUseCase,
    RetryTaskUseCase,
  ],
})
export class TasksModule {}
