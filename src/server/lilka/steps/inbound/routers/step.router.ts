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
import { StepFormatter } from '../formatters/step.formatter';

@Router({ alias: 'stepRouter' })
export class StepRouter {
  constructor(
    @Inject(StepService) private readonly stepService: StepService,
    private readonly stepFormatter: StepFormatter,
  ) {}

  @Query({
    output: QueryStepsOutput,
  })
  async querySteps() {
    const result = await this.stepService.querySteps();
    return this.stepFormatter.toPagedOutput(result);
  }

  @Query({
    input: QueryStepByIdInput,
    output: QueryStepByIdOutput,
  })
  async queryStepById(@Input() id: string) {
    const step = await this.stepService.queryStepById(id);
    return step ? this.stepFormatter.toDto(step) : null;
  }

  @Query({
    input: QueryStepsByAgencyInput,
    output: QueryStepsByAgencyOutput,
  })
  async queryStepsByAgency(@Input() agencyId: string) {
    const steps = await this.stepService.queryStepsByAgency(agencyId);
    return this.stepFormatter.toDtoList(steps);
  }

  @Mutation({
    input: MutationCreateStepInput,
    output: MutationCreateStepOutput,
  })
  async createStep(@Input() data: CreateStepInput) {
    const step = await this.stepService.createStep(data);
    return this.stepFormatter.toDto(step);
  }

  @Mutation({
    input: MutationUpdateStepInput,
    output: MutationUpdateStepOutput,
  })
  async updateStep(@Input() data: UpdateStepInput) {
    const step = await this.stepService.updateStep(data);
    return step ? this.stepFormatter.toDto(step) : null;
  }

  @Mutation({
    input: MutationDeleteStepInput,
    output: MutationDeleteStepOutput,
  })
  deleteStep(@Input() id: string) {
    return this.stepService.deleteStep(id);
  }
}
