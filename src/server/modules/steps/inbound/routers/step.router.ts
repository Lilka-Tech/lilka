import type { TextStreamPart, ToolSet } from 'ai';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import {
  type CreateStepInput,
  type ExecuteStepSequenceInput,
  MutationCreateStepInput,
  MutationCreateStepOutput,
  MutationDeleteStepInput,
  MutationDeleteStepOutput,
  MutationExecuteStepSequenceInput,
  MutationExecuteStepSequenceOutput,
  MutationUpdateStepInput,
  MutationUpdateStepOutput,
  QueryStepByIdInput,
  QueryStepByIdOutput,
  QueryStepsByAgencyInput,
  QueryStepsByAgencyOutput,
  QueryStepsOutput,
  type UpdateStepInput,
} from '@/server/modules/steps/inbound/dtos/step.dtos';
import type { QualityGateResultEvent, StepContextEvent } from '@/shared/stream-events';
import { StepService } from '../../domain/services/step.service';

@Router()
export class StepRouter {
  constructor(private readonly stepService: StepService) {}

  @Query({
    output: QueryStepsOutput,
  })
  querySteps() {
    return this.stepService.querySteps();
  }

  @Query({
    input: QueryStepByIdInput,
    output: QueryStepByIdOutput,
  })
  queryStepById(@Input() id: string) {
    return this.stepService.queryStepById(id);
  }

  @Query({
    input: QueryStepsByAgencyInput,
    output: QueryStepsByAgencyOutput,
  })
  queryStepsByAgency(@Input() agencyId: string) {
    return this.stepService.queryStepsByAgency(agencyId);
  }

  @Mutation({
    input: MutationCreateStepInput,
    output: MutationCreateStepOutput,
  })
  createStep(@Input() data: CreateStepInput) {
    return this.stepService.createStep(data);
  }

  @Mutation({
    input: MutationUpdateStepInput,
    output: MutationUpdateStepOutput,
  })
  updateStep(@Input() data: UpdateStepInput) {
    return this.stepService.updateStep(data);
  }

  @Mutation({
    input: MutationDeleteStepInput,
    output: MutationDeleteStepOutput,
  })
  deleteStep(@Input() id: string) {
    return this.stepService.deleteStep(id);
  }

  @Subscription({
    input: MutationExecuteStepSequenceInput,
    output: MutationExecuteStepSequenceOutput,
  })
  executeStepSequence(
    @Input() data: ExecuteStepSequenceInput,
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | StepContextEvent | QualityGateResultEvent
  > {
    return this.stepService.executeStepSequence(data.agencyId, data.initialInput);
  }
}
