import type { TextStreamPart, ToolSet } from 'ai';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateStepInput,
  type ExecuteStepSequenceInput,
  MutationCreateStep,
  MutationDeleteStep,
  MutationExecuteStepSequence,
  MutationUpdateStep,
  QueryStepById,
  QuerySteps,
  QueryStepsByAgency,
  type UpdateStepInput,
} from '@/server/modules/steps/inbound/dtos/step.dtos';
import { StepService } from '../../domain/services/step.service';

@Router()
export class StepRouter {
  constructor(private readonly stepService: StepService) {}

  @Query({
    output: QuerySteps.output,
  })
  querySteps() {
    return this.stepService.querySteps();
  }

  @Query({
    input: QueryStepById.input,
    output: QueryStepById.output,
  })
  queryStepById(@Input() id: string) {
    return this.stepService.queryStepById(id);
  }

  @Query({
    input: QueryStepsByAgency.input,
    output: QueryStepsByAgency.output,
  })
  queryStepsByAgency(@Input() agencyId: string) {
    return this.stepService.queryStepsByAgency(agencyId);
  }

  @Mutation({
    input: MutationCreateStep.input,
    output: MutationCreateStep.output,
  })
  createStep(@Input() data: CreateStepInput) {
    return this.stepService.createStep(data);
  }

  @Mutation({
    input: MutationUpdateStep.input,
    output: MutationUpdateStep.output,
  })
  updateStep(@Input() data: UpdateStepInput) {
    return this.stepService.updateStep(data);
  }

  @Mutation({
    input: MutationDeleteStep.input,
    output: MutationDeleteStep.output,
  })
  deleteStep(@Input() id: string) {
    return this.stepService.deleteStep(id);
  }

  @Subscription({
    input: MutationExecuteStepSequence.input,
    output: MutationExecuteStepSequence.output,
  })
  executeStepSequence(
    @Input() data: ExecuteStepSequenceInput,
  ): AsyncGenerator<TextStreamPart<ToolSet>> {
    return this.stepService.executeStepSequence(data.agencyId, data.initialInput);
  }
}
