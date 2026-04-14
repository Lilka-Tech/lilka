import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateStepInput,
  MutationCreateStepInput,
  MutationCreateStepOutput,
  MutationDeleteStepInput,
  MutationDeleteStepOutput,
  MutationUpdateStepInput,
  MutationUpdateStepOutput,
  QueryStepByIdInput,
  QueryStepByIdOutput,
  QueryStepsByAgencyInput,
  QueryStepsByAgencyOutput,
  QueryStepsOutput,
  type UpdateStepInput,
} from '@/server/lilka/steps/domain/dtos/step.dto';
import { StepService } from '../../domain/services/step.service';

@Router({ alias: 'stepRouter' })
export class StepRouter {
  constructor(@Inject(StepService) private readonly stepService: StepService) {}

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
}
