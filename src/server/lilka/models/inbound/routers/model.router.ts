import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CustomModelRouterConfigSchema } from '@/server/shared/types/custom-model-router';
import { ModelExecutionSequenceSchema } from '@/server/shared/types/execution-sequence';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { LocalModelManagerService } from '../../application/services/local-model-manager.service';
import type { ModelEntity } from '../../domain/entities/model.entity';
import { CustomModelService } from '../../domain/services/custom-model.service';
import { CreateModelUseCase } from '../../domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '../../domain/use-cases/delete-model.use-case';
import { EstimateCostUseCase } from '../../domain/use-cases/estimate-cost.use-case';
import { QueryAiUsageUseCase } from '../../domain/use-cases/query-ai-usage.use-case';
import { QueryModelByIdUseCase } from '../../domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from '../../domain/use-cases/query-models.use-case';
import { QueryModelsByProviderUseCase } from '../../domain/use-cases/query-models-by-provider.use-case';
import { UpdateModelUseCase } from '../../domain/use-cases/update-model.use-case';
import {
  AiUsageReportSchema,
  CancelLocalModelResultSchema,
  CostResultSchema,
  type CreateModelInput,
  CreateModelSchema,
  DeleteLocalModelResultSchema,
  type DeleteModelInput,
  DeleteModelSchema,
  DownloadLocalModelInputSchema,
  type EstimateCostInput,
  EstimateCostSchema,
  ListLocalModelsInputSchema,
  LocalModelPresetIdInputSchema,
  LocalModelStatusItemSchema,
  LocalModelsCatalogResponseSchema,
  ModelListResponseSchema,
  ModelResponseSchema,
  QueryAiUsageInputSchema,
  type QueryModelByIdInput,
  QueryModelByIdSchema,
  type QueryModelsByProviderInput,
  QueryModelsByProviderSchema,
  SyncAccountModelsResultSchema,
  type UpdateModelInput,
  UpdateModelSchema,
} from '../dtos/model.dto';

@Router()
export class ModelRouter {
  constructor(
    @InjectPinoLogger(ModelRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly queryModelByIdUseCase: QueryModelByIdUseCase,
    private readonly queryModelsByProviderUseCase: QueryModelsByProviderUseCase,
    private readonly createModelUseCase: CreateModelUseCase,
    private readonly updateModelUseCase: UpdateModelUseCase,
    private readonly deleteModelUseCase: DeleteModelUseCase,
    private readonly estimateCostUseCase: EstimateCostUseCase,
    private readonly queryAiUsageUseCase: QueryAiUsageUseCase,
    private readonly customModelService: CustomModelService,
    private readonly localModelManager: LocalModelManagerService,
  ) {}

  @Query({ input: z.object({ id: UuidSchema }), output: ModelExecutionSequenceSchema })
  async queryCustomModelSequence(@Input() input: { id: Parameters<CustomModelService['sequence']>[0] }) {
    try {
      return await this.customModelService.sequence(input.id);
    } catch (error) {
      throwModelMutationError(error);
    }
  }

  @Mutation({
    input: z.object({
      id: UuidSchema.optional(),
      name: z.string().trim().min(1),
      executionSequence: ModelExecutionSequenceSchema.refine((entries) => entries.length <= 250)
        .nullable()
        .optional(),
      routerConfig: CustomModelRouterConfigSchema.nullable().optional(),
    }),
    output: ModelResponseSchema,
  })
  async saveCustomModel(@Input() input: Parameters<CustomModelService['save']>[0]): Promise<ModelEntity> {
    try {
      return await this.customModelService.save(input);
    } catch (error) {
      throwModelMutationError(error);
    }
  }

  @Query({
    output: ModelListResponseSchema,
  })
  async queryModels(): Promise<ModelEntity[]> {
    this.logger.info('Querying models');

    const models = await this.queryModelsUseCase.execute();

    return models;
  }

  @Query({ input: QueryAiUsageInputSchema, output: AiUsageReportSchema })
  queryAiUsage(@Input() input?: z.infer<typeof QueryAiUsageInputSchema>) {
    return this.queryAiUsageUseCase.execute(input);
  }

  @Mutation({ output: SyncAccountModelsResultSchema })
  async syncAccountModels(): Promise<{ success: boolean }> {
    this.logger.info('Forcing re-discovery of connected OAuth account models');
    await this.queryModelsUseCase.syncAccountModels(true);
    return { success: true };
  }

  @Query({
    input: QueryModelByIdSchema,
    output: ModelResponseSchema.nullable(),
  })
  async queryModelById(@Input() data: QueryModelByIdInput): Promise<ModelEntity | null> {
    this.logger.info(`Querying model with id ${data.id}`);

    const model = await this.queryModelByIdUseCase.execute(data.id);

    return model;
  }

  @Query({
    input: QueryModelsByProviderSchema,
    output: ModelListResponseSchema,
  })
  async queryModelsByProvider(@Input() data: QueryModelsByProviderInput): Promise<ModelEntity[]> {
    this.logger.info(`Querying models by provider ${data.providerId}`);

    const models = await this.queryModelsByProviderUseCase.execute(data.providerId);

    return models;
  }

  @Mutation({
    input: CreateModelSchema,
    output: ModelResponseSchema,
  })
  async createModel(@Input() data: CreateModelInput): Promise<ModelEntity> {
    this.logger.info(`Creating model with name ${data.name}`);

    try {
      return await this.createModelUseCase.execute(data);
    } catch (error) {
      throwModelMutationError(error);
    }
  }

  @Mutation({
    input: UpdateModelSchema,
    output: ModelResponseSchema.nullable(),
  })
  async updateModel(@Input() data: UpdateModelInput): Promise<ModelEntity | null> {
    this.logger.info(`Updating model with id ${data.id}`);

    const { id, ...updateData } = data;
    try {
      return await this.updateModelUseCase.execute(id, updateData);
    } catch (error) {
      throwModelMutationError(error);
    }
  }

  @Query({
    input: EstimateCostSchema,
    output: CostResultSchema,
  })
  async estimateCost(@Input() data: EstimateCostInput) {
    this.logger.info(`Estimating cost for model ${data.id}`);

    const cost = await this.estimateCostUseCase.execute(data.id, data.inputTokens, data.outputTokens, data.cachedInputTokens);

    return cost;
  }

  @Mutation({
    input: DeleteModelSchema,
    output: z.object({ success: z.boolean() }),
  })
  async deleteModel(@Input() data: DeleteModelInput): Promise<{ success: boolean }> {
    this.logger.info(`Deleting model with id ${data.id}`);

    try {
      await this.deleteModelUseCase.execute(data.id);
    } catch (error) {
      throwModelMutationError(error);
    }

    return { success: true };
  }

  @Query({ input: ListLocalModelsInputSchema, output: LocalModelsCatalogResponseSchema })
  listLocalModels(@Input() input?: z.infer<typeof ListLocalModelsInputSchema>) {
    return this.localModelManager.listLocalModels(input?.slot);
  }

  @Mutation({ input: DownloadLocalModelInputSchema, output: LocalModelStatusItemSchema })
  async downloadLocalModel(@Input() input: z.infer<typeof DownloadLocalModelInputSchema>) {
    try {
      return await this.localModelManager.downloadLocalModel(input);
    } catch (error) {
      throwModelMutationError(error);
    }
  }

  @Mutation({ input: LocalModelPresetIdInputSchema, output: CancelLocalModelResultSchema })
  async cancelLocalModelDownload(@Input() input: z.infer<typeof LocalModelPresetIdInputSchema>) {
    try {
      return await this.localModelManager.cancelLocalModelDownload(input.presetId);
    } catch (error) {
      throwModelMutationError(error);
    }
  }

  @Mutation({ input: LocalModelPresetIdInputSchema, output: LocalModelStatusItemSchema })
  async activateLocalModel(@Input() input: z.infer<typeof LocalModelPresetIdInputSchema>) {
    try {
      return await this.localModelManager.activateLocalModel(input.presetId);
    } catch (error) {
      throwModelMutationError(error);
    }
  }

  @Mutation({ input: LocalModelPresetIdInputSchema, output: DeleteLocalModelResultSchema })
  async deleteLocalModel(@Input() input: z.infer<typeof LocalModelPresetIdInputSchema>) {
    try {
      return await this.localModelManager.deleteLocalModel(input.presetId);
    } catch (error) {
      throwModelMutationError(error);
    }
  }
}

function throwModelMutationError(error: unknown): never {
  if (error instanceof BadRequestException)
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: error.message,
      cause: error,
    });
  if (error instanceof ConflictException)
    throw new TRPCError({
      code: 'CONFLICT',
      message: error.message,
      cause: error,
    });
  if (error instanceof NotFoundException)
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: error.message,
      cause: error,
    });
  throw error;
}
