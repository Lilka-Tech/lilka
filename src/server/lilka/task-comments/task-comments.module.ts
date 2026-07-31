import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskRevisionEntity } from '@/server/lilka/workspace-lineages/domain/entities/task-revision.entity';
import { TaskCommentEntity } from './domain/entities/task-comment.entity';
import { TaskCommentService } from './domain/services/task-comment.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([TaskCommentEntity, TaskEntity, StepEntity, MessageEntity, TraceEventEntity, ExecutionTraceEntity, TaskRevisionEntity]),
    ExecutionTracesModule,
  ],
  providers: [TaskCommentService],
  exports: [TaskCommentService],
})
export class TaskCommentsModule {}
