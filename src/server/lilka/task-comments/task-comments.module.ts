import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskCommentEntity } from './domain/entities/task-comment.entity';
import { TaskCommentService } from './domain/services/task-comment.service';
import { TaskCommentExecutionScopeMigrationSeed } from './outbound/seed/task-comment-execution-scope-migration.seed';
import { TaskCommentTypeRemovalMigrationSeed } from './outbound/seed/task-comment-type-removal-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([TaskCommentEntity, TaskEntity, StepEntity, MessageEntity, TraceEventEntity, ExecutionTraceEntity]),
    ExecutionTracesModule,
  ],
  providers: [TaskCommentService, TaskCommentExecutionScopeMigrationSeed, TaskCommentTypeRemovalMigrationSeed],
  exports: [TaskCommentService],
})
export class TaskCommentsModule {}
