import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class QueryModelsByIdsUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(ids: string[]): Promise<ModelEntity[]> {
    this.logger.info(`Querying models by ids: ${ids.length}`);
    return this.modelsRepository.findByIds(ids);
  }
}
