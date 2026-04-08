import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/modules/lilka/agencies/agency.module';
import { MessagesModule } from '@/server/modules/lilka/messages/messages.module';
import { TaskEntity } from './domain/entities/task.entity';
import { TaskRepository } from './domain/repositories/task.repository';
import { TaskDependencyService } from './domain/services/task-dependency.service';
import { TaskExecutionService } from './domain/services/task-execution.service';
import { TaskStreamService } from './domain/services/task-stream.service';
import { StepLifecycleListener } from './domain/listeners/step-lifecycle.listener';
import { TasksRouter } from './inbound/routers/tasks.router';

@Module({
  imports: [TypeOrmModule.forFeature([TaskEntity]), MessagesModule, AgencyModule],

  providers: [
    TasksRouter,
    TaskDependencyService,
    TaskExecutionService,
    TaskRepository,
    TaskStreamService,
    StepLifecycleListener,
  ],
  exports: [TaskStreamService, TaskRepository, TaskExecutionService],
})
export class TasksModule {}
