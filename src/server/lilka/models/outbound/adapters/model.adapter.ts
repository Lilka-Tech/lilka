import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { ModelServiceContract } from '../../domain/contracts/model-service.contract';
import { ModelEntity } from '../../domain/entities/model.entity';
import type { ModelCreateData, ModelUpdateData } from '../../domain/types/model.type';
import { CreateModelUseCase } from '../../domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '../../domain/use-cases/delete-model.use-case';
import { QueryModelByIdUseCase } from '../../domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from '../../domain/use-cases/query-models.use-case';
import { QueryModelsByIdsUseCase } from '../../domain/use-cases/query-models-by-ids.use-case';
import { QueryModelsByProviderUseCase } from '../../domain/use-cases/query-models-by-provider.use-case';
import { UpdateModelUseCase } from '../../domain/use-cases/update-model.use-case';

@Injectable()
export class ModelAdapter extends ModelServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly queryModelByIdUseCase: QueryModelByIdUseCase,
    private readonly queryModelsByIdsUseCase: QueryModelsByIdsUseCase,
    private readonly queryModelsByProviderUseCase: QueryModelsByProviderUseCase,
    private readonly createModelUseCase: CreateModelUseCase,
    private readonly updateModelUseCase: UpdateModelUseCase,
    private readonly deleteModelUseCase: DeleteModelUseCase,
  ) {
    super();
    this.logger.setContext(ModelAdapter.name);
  }

  async findAll(): Promise<Result<ModelEntity[]>> {
    this.logger.info('Fetching all models via adapter');
    return ResultHelper.wrap(this.queryModelsUseCase.execute());
  }

  async findById(id: string): Promise<Result<ModelEntity>> {
    this.logger.info(`Fetching model ${id} via adapter`);
    const model = await this.queryModelByIdUseCase.execute(id);
    if (!model) {
      return ResultHelper.fail(new Error(`Model ${id} not found`));
    }
    return ResultHelper.ok(model);
  }

  async findByIds(ids: string[]): Promise<Result<ModelEntity[]>> {
    this.logger.info(`Fetching models ${ids.length} via adapter`);
    return ResultHelper.wrap(this.queryModelsByIdsUseCase.execute(ids));
  }

  async findByProvider(providerId: string): Promise<Result<ModelEntity[]>> {
    this.logger.info(`Fetching models for provider ${providerId} via adapter`);
    return ResultHelper.wrap(this.queryModelsByProviderUseCase.execute(providerId));
  }

  async create(data: Partial<ModelEntity>): Promise<Result<ModelEntity>> {
    this.logger.info('Creating model via adapter');
    return ResultHelper.wrap(this.createModelUseCase.execute(data as ModelCreateData));
  }

  async update(id: string, data: Partial<ModelEntity>): Promise<Result<ModelEntity>> {
    this.logger.info(`Updating model ${id} via adapter`);
    const updateData: ModelUpdateData = data as ModelUpdateData;
    const result = await this.updateModelUseCase.execute(id, updateData);
    if (!result) {
      return ResultHelper.fail(new Error(`Model ${id} not found for update`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting model ${id} via adapter`);
    return ResultHelper.wrap(this.deleteModelUseCase.execute(id));
  }
}
