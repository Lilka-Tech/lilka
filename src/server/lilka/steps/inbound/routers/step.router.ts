import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type ApplyModelConfigToAgencyAgentsInput,
  ApplyModelConfigToAgencyAgentsResponseSchema,
  ApplyModelConfigToAgencyAgentsSchema,
  type CreateStepInput,
  CreateStepSchema,
  DeleteStepResponseSchema,
  DeleteStepSchema,
  type MoveStepInput,
  MoveStepSchema,
  QueryStepByIdSchema,
  QueryStepsByAgencySchema,
  StepListResponseSchema,
  StepPagedListResponseSchema,
  StepResponseSchema,
  toStepListResponse,
  toStepPagedListResponse,
  toStepResponse,
  type UpdateStepInput,
  UpdateStepSchema,
} from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { SequentialAgencyFlowService } from '../../domain/services/sequential-agency-flow.service';
import { ApplyModelConfigToAgencyAgentsUseCase } from '../../domain/use-cases/apply-model-config-to-agency-agents.use-case';
import { CreateStepUseCase } from '../../domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '../../domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '../../domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from '../../domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from '../../domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '../../domain/use-cases/update-step.use-case';

@Router()
export class StepRouter {
  constructor(
    @InjectPinoLogger(StepRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryStepsUseCase: QueryStepsUseCase,
    private readonly queryStepByIdUseCase: QueryStepByIdUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
    private readonly applyModelConfigToAgencyAgentsUseCase: ApplyModelConfigToAgencyAgentsUseCase,
    private readonly sequentialAgencyFlowService: SequentialAgencyFlowService,
  ) {}

  @Query({
    output: StepPagedListResponseSchema,
  })
  async querySteps() {
    this.logger.debug(`input={}`);
    try {
      const result = await this.queryStepsUseCase.execute();
      const response = toStepPagedListResponse(result);
      this.logger.debug(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryStepByIdSchema,
    output: StepResponseSchema.nullable(),
  })
  async queryStepById(@Input() id: string) {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const step = await this.queryStepByIdUseCase.execute(id);
      const result = step ? toStepResponse(step) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: z.object({ stepId: z.string() }),
    output: z.any().nullable().optional(),
  })
  async getExecutionContext(@Input() input: { stepId: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    try {
      const step = await this.queryStepByIdUseCase.execute(input.stepId);
      const result = step?.executionContext ?? null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryStepsByAgencySchema,
    output: StepListResponseSchema,
  })
  async queryStepsByAgency(@Input() agencyId: string) {
    this.logger.debug(`input=${JSON.stringify({ agencyId })}`);
    try {
      const steps = await this.queryStepsByAgencyUseCase.execute(agencyId);
      const result = toStepListResponse(steps);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CreateStepSchema,
    output: StepResponseSchema,
  })
  async createStep(@Input() data: CreateStepInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const step = await this.createStepUseCase.execute(data);
      const result = toStepResponse(step);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: UpdateStepSchema,
    output: StepResponseSchema.nullable(),
  })
  async updateStep(@Input() data: UpdateStepInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const step = await this.updateStepUseCase.execute(data);
      const result = step ? toStepResponse(step) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: DeleteStepSchema,
    output: DeleteStepResponseSchema,
  })
  async deleteStep(@Input() id: string) {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const result = await this.deleteStepUseCase.execute(id);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ input: MoveStepSchema, output: z.void() })
  async moveStep(@Input() data: MoveStepInput) {
    await this.sequentialAgencyFlowService.moveBefore(data.agencyId, data.stepId, data.beforeStepId);
  }

  @Mutation({
    input: ApplyModelConfigToAgencyAgentsSchema,
    output: ApplyModelConfigToAgencyAgentsResponseSchema,
  })
  async applyModelConfigToAgencyAgents(@Input() data: ApplyModelConfigToAgencyAgentsInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.applyModelConfigToAgencyAgentsUseCase.execute(data);
      this.logger.debug(`completed updated=${result.updatedAgentIds.length}`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
