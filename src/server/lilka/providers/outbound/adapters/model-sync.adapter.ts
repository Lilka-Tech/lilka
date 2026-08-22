import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ModelSyncContract } from '../../domain/contracts/model-sync.contract';

@Injectable()
export class ModelSyncAdapter implements ModelSyncContract {
  constructor(
    @InjectPinoLogger(ModelSyncAdapter.name)
    private readonly logger: PinoLogger,
    private readonly modelsSeed: ModelsSeed,
  ) {}

  async seedModels(providerId: string, providerConfig: Parameters<ModelsSeed['seedModels']>[1], apiKey?: string): Promise<void> {
    this.logger.debug(`input=providerId="${providerId}", provider="${providerConfig.name}"`);
    await this.modelsSeed.seedModels(providerId, providerConfig, apiKey);
    this.logger.debug(`completed`);
  }
}
