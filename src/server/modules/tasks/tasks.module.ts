import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/modules/agencies/agency.module';
import { ModelsModule } from '@/server/modules/models/models.module';
import { TaskEntity } from './domain/entities/task.entity';
import { TaskRepository } from './domain/repositories/task.repository';
import { TaskDependencyService } from './domain/services/task-dependency.service';
import { TaskExecutionService } from './domain/services/task-execution.service';
import { TaskStreamService } from './domain/services/task-stream.service';
import { TasksRouter } from './inbound/routers/tasks.router';

@Module({
  imports: [TypeOrmModule.forFeature([TaskEntity]), AgencyModule, ModelsModule],

  providers: [
    TasksRouter,
    TaskDependencyService,
    TaskExecutionService,
    TaskRepository,
    TaskStreamService,
  ],
})
export class TasksModule {}
