import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { ModelServiceContract } from '../../domain/contracts/model-service.contract';
import { ModelEntity } from '../../domain/entities/model.entity';
import {
  type ModelCreateData,
  ModelService,
  type ModelUpdateData,
} from '../../domain/services/model.service';

@Injectable()
export class ModelAdapter extends ModelServiceContract {
  private readonly logger = new Logger(ModelAdapter.name);

  constructor(private readonly modelService: ModelService) {
    super();
  }

  async findAll(): Promise<Result<ModelEntity[]>> {
    this.logger.log('Fetching all models via adapter');
    return ResultHelper.wrap(this.modelService.queryModels());
  }

  async findById(id: string): Promise<Result<ModelEntity>> {
    this.logger.log(`Fetching model ${id} via adapter`);
    const model = await this.modelService.queryModelById(id);
    if (!model) {
      return ResultHelper.fail(new Error(`Model ${id} not found`));
    }
    return ResultHelper.ok(model);
  }

  async findByIds(ids: string[]): Promise<Result<ModelEntity[]>> {
    this.logger.log(`Fetching models ${ids.length} via adapter`);
    return ResultHelper.wrap(this.modelService.queryModelsByIds(ids));
  }

  async findByProvider(providerId: string): Promise<Result<ModelEntity[]>> {
    this.logger.log(`Fetching models for provider ${providerId} via adapter`);
    return ResultHelper.wrap(this.modelService.queryModelsByProvider(providerId));
  }

  async create(data: Partial<ModelEntity>): Promise<Result<ModelEntity>> {
    this.logger.log('Creating model via adapter');
    return ResultHelper.wrap(this.modelService.createModel(data as ModelCreateData));
  }

  async update(id: string, data: Partial<ModelEntity>): Promise<Result<ModelEntity>> {
    this.logger.log(`Updating model ${id} via adapter`);
    const updateData: ModelUpdateData = data as ModelUpdateData;
    const result = await this.modelService.updateModel(id, updateData);
    if (!result) {
      return ResultHelper.fail(new Error(`Model ${id} not found for update`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting model ${id} via adapter`);
    return ResultHelper.wrap(this.modelService.deleteModel(id));
  }
}
