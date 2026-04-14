import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class QueryModelsUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<ModelEntity[]> {
    this.logger.info('Querying all models');
    const models = await this.modelsRepository.findAll();
    this.logger.info(`Found ${models.length} models`);
    return models;
  }
}
