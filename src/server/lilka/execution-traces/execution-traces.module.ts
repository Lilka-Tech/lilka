import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ContextCheckpointEntity } from './domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from './domain/entities/context-checkpoint-pointer.entity';
import { ContextCheckpointSourceEntity } from './domain/entities/context-checkpoint-source.entity';
import { ContextSnapshotEntity } from './domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from './domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from './domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from './domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from './domain/entities/response-part-batch.entity';
import { TraceEventEntity } from './domain/entities/trace-event.entity';
import { TraceRedactionService } from './domain/services/trace-redaction.service';
import { ExecutionTraceRouter } from './inbound/routers/execution-trace.router';
import { ExecutionJournalMigrationSeed } from './outbound/seed/execution-journal-migration.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ExecutionTraceEntity,
      TraceEventEntity,
      ContextSnapshotEntity,
      ContextSnapshotBodyEntity,
      ContextCheckpointEntity,
      ContextCheckpointPointerEntity,
      ContextCheckpointSourceEntity,
      ExecutionModelCallEntity,
      ResponsePartBatchEntity,
      TaskEntity,
      ProjectEntity,
    ]),
  ],
  providers: [
    ExecutionTraceRouter,
    ExecutionTraceService,
    ExecutionJournalService,
    ContextCheckpointService,
    TraceRedactionService,
    ExecutionJournalMigrationSeed,
  ],
  exports: [ExecutionTraceService, ExecutionJournalService, ContextCheckpointService, TraceRedactionService],
})
export class ExecutionTracesModule {}
