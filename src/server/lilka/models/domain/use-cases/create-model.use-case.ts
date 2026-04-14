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
    this.logger.info(`Creating model: ${data.name} for provider: ${data.providerId}`);
    const model = await this.modelsRepository.create({
      providerId: data.providerId,
      name: data.name,
      supportsTools: data.supportsTools,
      supportsStreaming: data.supportsStreaming,
      contextWindow: data.contextWindow,
    });
    this.logger.info(`Model created: ${model.id}`);
    return model;
  }
}
