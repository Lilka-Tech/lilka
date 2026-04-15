import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ProviderClassifierService } from '../services/provider-classifier.service';
import type { SyncAllModelsResult } from '../types/sync-all-models-result.type';
import { QueryProvidersUseCase } from './query-providers.use-case';

@Injectable()
export class SyncAllModelsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly modelSync: ModelsSeed,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
  ) {
    this.logger.setContext(SyncAllModelsUseCase.name);
  }

  async execute(): Promise<SyncAllModelsResult> {
    const providers = await this.queryProvidersUseCase.execute();
    let synced = 0;
    const failed: Array<{ provider: string; error: string }> = [];

    for (const provider of providers) {
      const isLocal = ProviderClassifierService.isLocalProvider(provider.name);
      if (!provider.apiKey && !isLocal) continue;

      try {
        await this.modelSync.seedModels(
          provider.id,
          { name: provider.name, baseUrl: provider.baseUrl },
          provider.apiKey,
        );
        synced++;
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        failed.push({ provider: provider.name, error });
      }
    }

    return { synced, failed };
  }
}
