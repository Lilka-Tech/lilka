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
import { CreateStepUseCase } from '../../domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '../../domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '../../domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from '../../domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from '../../domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '../../domain/use-cases/update-step.use-case';
import { StepFormatter } from '../formatters/step.formatter';

@Router({ alias: 'stepRouter' })
export class StepRouter {
  constructor(
    private readonly queryStepsUseCase: QueryStepsUseCase,
    private readonly queryStepByIdUseCase: QueryStepByIdUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
    private readonly stepFormatter: StepFormatter,
  ) {}

  @Query({
    output: QueryStepsOutput,
  })
  async querySteps() {
    const result = await this.queryStepsUseCase.execute();
    return this.stepFormatter.toPagedOutput(result);
  }

  @Query({
    input: QueryStepByIdInput,
    output: QueryStepByIdOutput,
  })
  async queryStepById(@Input() id: string) {
    const step = await this.queryStepByIdUseCase.execute(id);
    return step ? this.stepFormatter.toDto(step) : null;
  }

  @Query({
    input: QueryStepsByAgencyInput,
    output: QueryStepsByAgencyOutput,
  })
  async queryStepsByAgency(@Input() agencyId: string) {
    const steps = await this.queryStepsByAgencyUseCase.execute(agencyId);
    return this.stepFormatter.toDtoList(steps);
  }

  @Mutation({
    input: MutationCreateStepInput,
    output: MutationCreateStepOutput,
  })
  async createStep(@Input() data: CreateStepInput) {
    const step = await this.createStepUseCase.execute(data);
    return this.stepFormatter.toDto(step);
  }

  @Mutation({
    input: MutationUpdateStepInput,
    output: MutationUpdateStepOutput,
  })
  async updateStep(@Input() data: UpdateStepInput) {
    const step = await this.updateStepUseCase.execute(data);
    return step ? this.stepFormatter.toDto(step) : null;
  }

  @Mutation({
    input: MutationDeleteStepInput,
    output: MutationDeleteStepOutput,
  })
  deleteStep(@Input() id: string) {
    return this.deleteStepUseCase.execute(id);
  }
}
