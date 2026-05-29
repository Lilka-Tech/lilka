import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class QueryModelByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryModelByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(id: string): Promise<ModelEntity | null> {
    this.logger.info(`Querying model with id ${id}`);

    const model = await this.modelsRepository.findById(id);

    this.logger.info(`Model with id ${id} ${model ? 'found' : 'not found'}`);

    return model;
  }
}
