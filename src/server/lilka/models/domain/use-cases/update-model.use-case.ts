import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';
import type { ModelUpdateData } from '../types/model.type';
import { QueryModelByIdUseCase } from './query-model-by-id.use-case';

@Injectable()
export class UpdateModelUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly queryModelByIdUseCase: QueryModelByIdUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, data: ModelUpdateData): Promise<ModelEntity | null> {
    this.logger.info(`Updating model: ${id}`);
    await this.modelsRepository.update(id, data);
    this.logger.info(`Model ${id} updated`);
    return this.queryModelByIdUseCase.execute(id);
  }
}
