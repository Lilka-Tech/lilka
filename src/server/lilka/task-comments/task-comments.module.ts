import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskCommentEntity } from './domain/entities/task-comment.entity';
import { TaskCommentService } from './domain/services/task-comment.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([TaskCommentEntity, TaskEntity, StepEntity, MessageEntity, TraceEventEntity, ExecutionTraceEntity]),
    forwardRef(() => MessagesModule),
  ],
  providers: [TaskCommentService],
  exports: [TaskCommentService],
})
export class TaskCommentsModule {}
