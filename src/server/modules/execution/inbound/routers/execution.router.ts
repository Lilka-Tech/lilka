import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type MakeExecutionInput,
  MutationMakeExecution,
  QueryExecutionByAgency,
  QueryExecutionById,
  QueryExecutionByType,
  QueryExecutionHistories,
} from '@/server/modules/execution/inbound/dtos/execution.dtos';
import { ExecutionService } from '../../domain/services/execution.service';

@Router()
export class ExecutionRouter {
  constructor(private readonly executionService: ExecutionService) {}

  @Query({
    input: QueryExecutionHistories.input,
    output: QueryExecutionHistories.output,
  })
  queryExecutionHistories(@Input() input: { take: number; offset: number }) {
    return this.executionService.queryExecutionHistories(input.take, input.offset);
  }

  @Query({
    input: QueryExecutionById.input,
    output: QueryExecutionById.output,
  })
  queryExecutionById(@Input() id: string) {
    return this.executionService.queryExecutionById(id);
  }

  @Query({
    input: QueryExecutionByAgency.input,
    output: QueryExecutionByAgency.output,
  })
  queryExecutionHistoriesByAgency(
    @Input() input: { agencyId: string; take: number; offset: number },
  ) {
    return this.executionService.queryExecutionHistoriesByAgency(
      input.agencyId,
      input.take,
      input.offset,
    );
  }

  @Query({
    input: QueryExecutionByType.input,
    output: QueryExecutionByType.output,
  })
  queryExecutionHistoriesByType(
    @Input()
    input: { type: 'agency' | 'step' | 'command' | 'raw'; take: number; offset: number },
  ) {
    return this.executionService.queryExecutionHistoriesByType(
      input.type,
      input.take,
      input.offset,
    );
  }

  @Mutation({
    input: MutationMakeExecution.input,
    output: MutationMakeExecution.output,
  })
  makeExecution(@Input() data: MakeExecutionInput) {
    return this.executionService.createExecution(data);
  }
}
