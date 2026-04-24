import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ModelCreateData } from '../dtos/model.dto';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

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
        pricePerMTokensIn: data.pricePerMTokensIn,
        pricePerMTokensOut: data.pricePerMTokensOut,
      });
      this.logger.info(`completed`);
      return model;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
