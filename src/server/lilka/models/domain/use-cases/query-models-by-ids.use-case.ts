import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class QueryModelsByIdsUseCase {
  constructor(
    @InjectPinoLogger(QueryModelsByIdsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(ids: string[]): Promise<ModelEntity[]> {
    this.logger.info(`Querying models by ${ids.length} ids`);

    const models = await this.modelsRepository.findByIds(ids);

    this.logger.info(`Found ${models.length} models`);

    return models;
  }
}
