import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class QueryModelsByProviderUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(providerId: string): Promise<ModelEntity[]> {
    this.logger.info(`Querying models for provider: ${providerId}`);
    return this.modelsRepository.findByProvider(providerId);
  }
}
