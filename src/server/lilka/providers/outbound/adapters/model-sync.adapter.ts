import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ModelSyncContract } from '../../domain/contracts/model-sync.contract';

@Injectable()
export class ModelSyncAdapter implements ModelSyncContract {
  constructor(
    @InjectPinoLogger(ModelSyncAdapter.name)
    private readonly logger: PinoLogger,
    private readonly modelsSeed: ModelsSeed,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async seedModels(providerId: string, providerConfig: Parameters<ModelsSeed['seedModels']>[1], apiKey?: string): Promise<void> {
    this.logger.debug(`input=providerId="${providerId}", provider="${providerConfig.name}"`);
    const [, error] = await this.modelsSeed.seedModels(providerId, providerConfig, apiKey);
    if (error) throw error;
    this.logger.debug(`completed`);
  }

  async clearPricing(providerId: string): Promise<void> {
    await this.modelsRepository.clearPricingByProvider(providerId);
  }
}
