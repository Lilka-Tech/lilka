import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ContextCheckpointEntity } from './domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from './domain/entities/context-checkpoint-pointer.entity';
import { ContextSnapshotEntity } from './domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from './domain/entities/context-snapshot-body.entity';
import { ExecutionTraceEntity } from './domain/entities/execution-trace.entity';
import { TraceEventEntity } from './domain/entities/trace-event.entity';
import { ContextCheckpointService } from './domain/services/context-checkpoint.service';
import { ExecutionTraceService } from './domain/services/execution-trace.service';
import { TraceRedactionService } from './domain/services/trace-redaction.service';
import { ExecutionTraceRouter } from './inbound/routers/execution-trace.router';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ExecutionTraceEntity,
      TraceEventEntity,
      ContextSnapshotEntity,
      ContextSnapshotBodyEntity,
      ContextCheckpointEntity,
      ContextCheckpointPointerEntity,
      TaskEntity,
      ProjectEntity,
    ]),
  ],
  providers: [ExecutionTraceRouter, ExecutionTraceService, ContextCheckpointService, TraceRedactionService],
  exports: [ExecutionTraceService, ContextCheckpointService, TraceRedactionService],
})
export class ExecutionTracesModule {}
