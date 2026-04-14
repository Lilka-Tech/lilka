import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class QueryModelByIdUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<ModelEntity | null> {
    this.logger.info(`Querying model by id: ${id}`);
    const model = await this.modelsRepository.findById(id);
    this.logger.info(model ? `Found model: ${model.name}` : `Model not found: ${id}`);
    return model;
  }
}
