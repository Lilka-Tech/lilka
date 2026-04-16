import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateStepInput,
  MutationCreateStepInput,
  MutationDeleteStepInput,
  MutationUpdateStepInput,
  QueryStepByIdInput,
  QueryStepsByAgencyInput,
  type UpdateStepInput,
} from '@/server/lilka/steps/domain/dtos/step.dto';
import { StepResponseDto } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';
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
    private readonly logger: PinoLogger,
    private readonly queryStepsUseCase: QueryStepsUseCase,
    private readonly queryStepByIdUseCase: QueryStepByIdUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
    private readonly stepFormatter: StepFormatter,
  ) {}

  @Query({
    output: StepResponseDto.QueryStepsOutput,
  })
  async querySteps() {
    this.logger.info(`input={}`);
    try {
      const result = await this.queryStepsUseCase.execute();
      const response = this.stepFormatter.toStepPagedListResponse(result);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryStepByIdInput,
    output: StepResponseDto.QueryStepByIdOutput,
  })
  async queryStepById(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const step = await this.queryStepByIdUseCase.execute(id);
      const result = step ? this.stepFormatter.toStepResponse(step) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryStepsByAgencyInput,
    output: StepResponseDto.QueryStepsByAgencyOutput,
  })
  async queryStepsByAgency(@Input() agencyId: string) {
    this.logger.info(`input=${JSON.stringify({ agencyId })}`);
    try {
      const steps = await this.queryStepsByAgencyUseCase.execute(agencyId);
      const result = this.stepFormatter.toStepListResponse(steps);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateStepInput,
    output: StepResponseDto.MutationCreateStepOutput,
  })
  async createStep(@Input() data: CreateStepInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const step = await this.createStepUseCase.execute(data);
      const result = this.stepFormatter.toStepResponse(step);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateStepInput,
    output: StepResponseDto.MutationUpdateStepOutput,
  })
  async updateStep(@Input() data: UpdateStepInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const step = await this.updateStepUseCase.execute(data);
      const result = step ? this.stepFormatter.toStepResponse(step) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteStepInput,
    output: StepResponseDto.MutationDeleteStepOutput,
  })
  async deleteStep(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const result = await this.deleteStepUseCase.execute(id);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
