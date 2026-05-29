import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelSyncContract } from '../contracts/model-sync.contract';
import { ProviderClassifier } from '../services/provider-classifier.service';
import { QueryProvidersUseCase } from './query-providers.use-case';

export type SyncAllModelsResult = {
  synced: number;
  failed: Array<{ provider: string; error: string }>;
};

@Injectable()
export class SyncAllModelsUseCase {
  constructor(
    @InjectPinoLogger(SyncAllModelsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelSync: ModelSyncContract,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
  ) {}

  async execute(): Promise<SyncAllModelsResult> {
    this.logger.info('Syncing models for all providers');
    const providers = await this.queryProvidersUseCase.execute();
    let synced = 0;
    const failed: Array<{ provider: string; error: string }> = [];

    for (const provider of providers) {
      const isLocal = ProviderClassifier.isLocal(provider.name);
      if (!provider.apiKey && !isLocal) continue;

      try {
        await this.modelSync.seedModels(
          provider.id,
          {
            name: provider.name,
            baseUrl: provider.baseUrl,
            authFields: provider.authFields,
          },
          provider.apiKey,
        );
        synced++;
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        failed.push({ provider: provider.name, error });
      }
    }

    this.logger.info(`Completed syncing models: ${synced} synced, ${failed.length} failed`);
    return { synced, failed };
  }
}
