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
import { ApplyModelConfigToAgencyAgentsUseCase } from '../../domain/use-cases/apply-model-config-to-agency-agents.use-case';
import { CreateStepUseCase } from '../../domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '../../domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '../../domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from '../../domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from '../../domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '../../domain/use-cases/update-step.use-case';

@Router()
export class StationRouter {
  constructor(
    @InjectPinoLogger(StationRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryStepsUseCase: QueryStepsUseCase,
    private readonly queryStepByIdUseCase: QueryStepByIdUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
    private readonly applyModelConfigToAgencyAgentsUseCase: ApplyModelConfigToAgencyAgentsUseCase,
  ) {}

  @Query({
    output: StepPagedListResponseSchema,
  })
  async queryStations() {
    this.logger.debug('queryStations');
    const result = await this.queryStepsUseCase.execute();
    return toStepPagedListResponse(result);
  }

  @Query({
    input: QueryStepByIdSchema,
    output: StepResponseSchema.nullable(),
  })
  async queryStationById(@Input() id: string) {
    this.logger.debug(`queryStationById id=${id}`);
    const step = await this.queryStepByIdUseCase.execute(id);
    return step ? toStepResponse(step) : null;
  }

  @Query({
    input: z.object({ stepId: z.string() }),
    output: z.any().nullable().optional(),
  })
  async getExecutionContext(@Input() input: { stepId: string }) {
    this.logger.debug(`getExecutionContext stepId=${input.stepId}`);
    const step = await this.queryStepByIdUseCase.execute(input.stepId);
    return step?.executionContext ?? null;
  }

  @Query({
    input: QueryStepsByAgencySchema,
    output: StepListResponseSchema,
  })
  async queryStationsByLine(@Input() lineId: string) {
    this.logger.debug(`queryStationsByLine lineId=${lineId}`);
    const steps = await this.queryStepsByAgencyUseCase.execute(lineId);
    return toStepListResponse(steps);
  }

  @Mutation({
    input: CreateStepSchema,
    output: StepResponseSchema,
  })
  async createStation(@Input() data: CreateStepInput) {
    this.logger.debug(`createStation name=${data.name}`);
    const step = await this.createStepUseCase.execute(data);
    return toStepResponse(step);
  }

  @Mutation({
    input: UpdateStepSchema,
    output: StepResponseSchema.nullable(),
  })
  async updateStation(@Input() data: UpdateStepInput) {
    this.logger.debug(`updateStation id=${data.id}`);
    const step = await this.updateStepUseCase.execute(data);
    return step ? toStepResponse(step) : null;
  }

  @Mutation({
    input: DeleteStepSchema,
    output: DeleteStepResponseSchema,
  })
  async deleteStation(@Input() id: string) {
    this.logger.debug(`deleteStation id=${id}`);
    return await this.deleteStepUseCase.execute(id);
  }

  @Mutation({
    input: ApplyModelConfigToAgencyAgentsSchema,
    output: ApplyModelConfigToAgencyAgentsResponseSchema,
  })
  async applyModelConfigToLineAgents(@Input() data: ApplyModelConfigToAgencyAgentsInput) {
    this.logger.debug(`applyModelConfigToLineAgents lineId=${data.agencyId}`);
    return await this.applyModelConfigToAgencyAgentsUseCase.execute(data);
  }
}
