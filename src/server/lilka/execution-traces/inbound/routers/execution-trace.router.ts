import { Input, Query, Router } from 'nestjs-trpc';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import {
  ExecutionEventDetailInputSchema,
  ExecutionEventDetailSchema,
  ExecutionEventsExportSchema,
  ExecutionEventsPageSchema,
  ExecutionRunsSchema,
  ExecutionTraceDetailResponseSchema,
  ExportExecutionEventsInputSchema,
  ListExecutionEventsInputSchema,
  ListExecutionRunsInputSchema,
  QueryExecutionTraceInputSchema,
} from '../dtos/execution-trace.dto';

@Router()
export class ExecutionTraceRouter {
  constructor(private readonly traces: ExecutionTraceService) {}

  @Query({
    input: QueryExecutionTraceInputSchema,
    output: ExecutionTraceDetailResponseSchema,
  })
  queryExecutionTrace(@Input() input: { projectId: string; traceId: string }) {
    return this.traces.queryTrace(input.projectId, input.traceId);
  }

  @Query({ input: ListExecutionRunsInputSchema, output: ExecutionRunsSchema })
  listExecutionRuns(@Input() input: { projectId: string; conversationId?: string; taskId?: string; cursor?: string; limit?: number }) {
    return this.traces.listRuns(input);
  }

  @Query({ input: ExecutionEventDetailInputSchema, output: ExecutionEventDetailSchema })
  getExecutionEventDetail(@Input() input: { projectId: string; executionId: string; eventId: string }) {
    return this.traces.getEventDetail(input);
  }

  @Query({ input: ListExecutionEventsInputSchema, output: ExecutionEventsPageSchema })
  listExecutionEvents(
    @Input()
    input: {
      projectId: string;
      executionId?: string;
      conversationId?: string;
      taskId?: string;
      afterSequence?: number;
      beforeSequence?: number;
      limit?: number;
      types?: string[];
      category?: 'model' | 'reasoning' | 'tool' | 'message' | 'compaction' | 'workflow' | 'error' | 'system';
      modelCallId?: string;
      search?: string;
    },
  ) {
    return this.traces.listEvents(input);
  }

  @Query({ input: ExportExecutionEventsInputSchema, output: ExecutionEventsExportSchema })
  exportExecutionEvents(
    @Input()
    input: {
      projectId: string;
      executionId?: string;
      conversationId?: string;
      taskId?: string;
      types?: string[];
      category?: 'model' | 'reasoning' | 'tool' | 'message' | 'compaction' | 'workflow' | 'error' | 'system';
      modelCallId?: string;
      search?: string;
      eventIds?: string[];
    },
  ) {
    return this.traces.exportEvents(input);
  }
}
