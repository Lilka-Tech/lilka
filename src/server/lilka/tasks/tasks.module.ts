import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { AgencyContract } from './domain/contracts/agency.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { MessageContract } from './domain/contracts/message.contract';
import { TaskServiceContract } from './domain/contracts/task-service.contract';
import { TaskEntity } from './domain/entities/task.entity';
import { TaskRepository } from './domain/repositories/task.repository';
import { TaskDependencyService } from './domain/services/task-dependency.service';
import { TaskExecutionService } from './domain/services/task-execution.service';
import { TaskStreamService } from './domain/services/task-stream.service';
import { TasksRouter } from './inbound/routers/tasks.router';
import { AgencyAdapter } from './outbound/adapters/agency.adapter';
import { MessageAdapter } from './outbound/adapters/message.adapter';
import { TaskAdapter } from './outbound/adapters/task.adapter';
import { TaskCompletedListener } from './outbound/listeners/task-completed.listener';
import { TaskProgressChunkMapper } from './outbound/mappers/task-progress-chunk.mapper';

@Module({
  imports: [TypeOrmModule.forFeature([TaskEntity]), MessagesModule, AgencyModule, EventsModule],

  providers: [
    TasksRouter,
    TaskDependencyService,
    TaskExecutionService,
    TaskRepository,
    TaskStreamService,
    TaskAdapter,
    TaskCompletedListener,
    TaskProgressChunkMapper,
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
  exports: [TaskStreamService, TaskRepository, TaskExecutionService, TaskServiceContract],
})
export class TasksModule {}
