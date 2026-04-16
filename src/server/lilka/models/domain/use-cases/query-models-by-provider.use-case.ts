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
    this.logger.info(`input=${JSON.stringify({ providerId })}`);
    try {
      const models = await this.modelsRepository.findByProvider(providerId);
      this.logger.info(`completed`);
      return models;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
