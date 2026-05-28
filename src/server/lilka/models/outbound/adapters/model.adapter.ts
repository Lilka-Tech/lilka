import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ModelServiceContract } from '../../domain/contracts/model-service.contract';
import { ModelEntity } from '../../domain/entities/model.entity';
import { QueryModelByIdUseCase } from '../../domain/use-cases/query-model-by-id.use-case';
import { QueryModelsByProviderUseCase } from '../../domain/use-cases/query-models-by-provider.use-case';

@Injectable()
export class ModelAdapter implements ModelServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryModelByIdUseCase: QueryModelByIdUseCase,
    private readonly queryModelsByProviderUseCase: QueryModelsByProviderUseCase,
  ) {}

  async findById(id: string): Promise<Result<ModelEntity | null>> {
    this.logger.info({ id }, 'Fetching model by id');
    try {
      return [await this.queryModelByIdUseCase.execute(id), null];
    } catch (error) {
      return [null, error instanceof Error ? error : new Error(String(error))];
    }
  }

  async findByProvider(providerId: string): Promise<ModelEntity[]> {
    this.logger.info({ providerId }, 'Fetching models by provider');
    return this.queryModelsByProviderUseCase.execute(providerId);
  }
}
