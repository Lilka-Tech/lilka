import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type MakeExecutionInput,
  MutationMakeExecutionInput,
  MutationMakeExecutionOutput,
  QueryExecutionByAgencyInput,
  QueryExecutionByAgencyOutput,
  QueryExecutionByIdInput,
  QueryExecutionByIdOutput,
  QueryExecutionByTaskInput,
  QueryExecutionByTaskOutput,
  QueryExecutionByTypeInput,
  QueryExecutionByTypeOutput,
  QueryExecutionHistoriesInput,
  QueryExecutionHistoriesOutput,
} from '@/server/modules/execution/inbound/dtos/execution.dtos';
import { ExecutionService } from '../../domain/services/execution.service';

@Router()
export class ExecutionRouter {
  constructor(private readonly executionService: ExecutionService) {}

  @Query({
    input: QueryExecutionHistoriesInput,
    output: QueryExecutionHistoriesOutput,
  })
  queryExecutionHistories(@Input() input: { take: number; offset: number }) {
    return this.executionService.queryExecutionHistories(input.take, input.offset);
  }

  @Query({
    input: QueryExecutionByIdInput,
    output: QueryExecutionByIdOutput,
  })
  queryExecutionById(@Input() id: string) {
    return this.executionService.queryExecutionById(id);
  }

  @Query({
    input: QueryExecutionByAgencyInput,
    output: QueryExecutionByAgencyOutput,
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
    input: QueryExecutionByTypeInput,
    output: QueryExecutionByTypeOutput,
  })
  queryExecutionHistoriesByType(
    @Input()
    input: { type: 'agency' | 'step' | 'command' | 'raw' | 'subagent'; take: number; offset: number },
  ) {
    return this.executionService.queryExecutionHistoriesByType(
      input.type,
      input.take,
      input.offset,
    );
  }

  @Query({
    input: QueryExecutionByTaskInput,
    output: QueryExecutionByTaskOutput,
  })
  queryExecutionsByTask(
    @Input() input: { taskId: string; take: number; offset: number },
  ) {
    return this.executionService.queryExecutionsByTask(
      input.taskId,
      input.take,
      input.offset,
    );
  }

  @Mutation({
    input: MutationMakeExecutionInput,
    output: MutationMakeExecutionOutput,
  })
  makeExecution(@Input() data: MakeExecutionInput) {
    return this.executionService.createExecution(data);
  }
}
