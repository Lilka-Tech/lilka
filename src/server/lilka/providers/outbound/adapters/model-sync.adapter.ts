import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ModelSyncContract } from '../../domain/contracts/model-sync.contract';

@Injectable()
export class ModelSyncAdapter extends ModelSyncContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly modelsSeed: ModelsSeed,
  ) {
    super();
  }

  async seedModels(providerId: string, providerConfig: { name: string; baseUrl: string }, apiKey?: string): Promise<void> {
    this.logger.info(`input=providerId="${providerId}", provider="${providerConfig.name}"`);
    await this.modelsSeed.seedModels(providerId, providerConfig as Parameters<ModelsSeed['seedModels']>[1], apiKey);
    this.logger.info(`completed`);
  }
}
