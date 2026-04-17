import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type CreateModelInput,
  MutationCreateModelInput,
  MutationDeleteModelInput,
  MutationUpdateModelInput,
  QueryModelByIdInput,
  QueryModelsByProviderInput,
} from '@/server/lilka/models/domain/dtos/model.dto';
import { ModelType } from '@/server/shared/domain/enums/model-type.enum';
import { CreateModelUseCase } from '../../domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '../../domain/use-cases/delete-model.use-case';
import { QueryModelByIdUseCase } from '../../domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from '../../domain/use-cases/query-models.use-case';
import { QueryModelsByProviderUseCase } from '../../domain/use-cases/query-models-by-provider.use-case';
import { UpdateModelUseCase } from '../../domain/use-cases/update-model.use-case';
import { ModelFormatter } from '../formatters/model.formatter';
import { ModelResponseDto } from '../response-dtos/model.response-dto';

@Router({ alias: 'modelRouter' })
export class ModelRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly queryModelByIdUseCase: QueryModelByIdUseCase,
    private readonly queryModelsByProviderUseCase: QueryModelsByProviderUseCase,
    private readonly createModelUseCase: CreateModelUseCase,
    private readonly updateModelUseCase: UpdateModelUseCase,
    private readonly deleteModelUseCase: DeleteModelUseCase,
    private readonly modelFormatter: ModelFormatter,
  ) {}

  @Query({
    output: ModelResponseDto.QueryModelsResponse,
  })
  async queryModels() {
    this.logger.info(`input={}`);
    try {
      const models = await this.queryModelsUseCase.execute();
      const result = this.modelFormatter.toModelListResponse(models);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryModelByIdInput,
    output: ModelResponseDto.QueryModelByIdResponse,
  })
  async queryModelById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const model = await this.queryModelByIdUseCase.execute(data.id);
      const result = model ? this.modelFormatter.toModelResponse(model) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryModelsByProviderInput,
    output: ModelResponseDto.QueryModelsByProviderResponse,
  })
  async queryModelsByProvider(@Input() providerId: string) {
    this.logger.info(`input=${JSON.stringify({ providerId })}`);
    try {
      const models = await this.queryModelsByProviderUseCase.execute(providerId);
      const result = this.modelFormatter.toModelListResponse(models);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateModelInput,
    output: ModelResponseDto.MutationCreateModelResponse,
  })
  async createModel(@Input() data: CreateModelInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const model = await this.createModelUseCase.execute(data);
      const result = this.modelFormatter.toModelResponse(model);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateModelInput,
    output: ModelResponseDto.MutationUpdateModelResponse,
  })
  async updateModel(@Input() data: { id: string; name?: string; type?: ModelType }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const model = await this.updateModelUseCase.execute(data.id, data);
      const result = model ? this.modelFormatter.toModelResponse(model) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.object({ success: z.boolean() }),
  })
  async deleteModel(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.deleteModelUseCase.execute(data.id);
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
