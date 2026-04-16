import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';
import type { ModelCreateData } from '../types/model.type';

@Injectable()
export class CreateModelUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: ModelCreateData): Promise<ModelEntity> {
    this.logger.info(`input=${JSON.stringify({ name: data.name, providerId: data.providerId })}`);
    try {
      const model = await this.modelsRepository.create({
        providerId: data.providerId,
        name: data.name,
        supportsTools: data.supportsTools,
        supportsStreaming: data.supportsStreaming,
        contextWindow: data.contextWindow,
      });
      this.logger.info(`completed`);
      return model;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
