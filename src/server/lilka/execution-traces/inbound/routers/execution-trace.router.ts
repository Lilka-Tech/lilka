import { Input, Query, Router } from 'nestjs-trpc';
import { ExecutionTraceService } from '../../domain/services/execution-trace.service';
import { ExecutionTraceDetailResponseSchema, QueryExecutionTraceInputSchema } from '../dtos/execution-trace.dto';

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
}
