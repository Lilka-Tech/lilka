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
    const syncableProviders = providers.filter(
      (provider) =>
        !ProviderClassifier.hasUnconfiguredBaseUrlTemplate(provider.baseUrl) &&
        (provider.apiKey || provider.credentials?.length || ProviderClassifier.isLocal(provider.name) || ProviderClassifier.isKeylessFreeApi(provider.name)),
    );
    const results = await Promise.all(
      syncableProviders.map(async (provider) => {
        try {
          if (
            !provider.apiKey &&
            !ProviderClassifier.isLocal(provider.name) &&
            !ProviderClassifier.isKeylessFreeApi(provider.name) &&
            provider.credentials?.length
          ) {
            return { synced: false, provider: provider.name, error: 'Selecione uma chave nas configurações do provedor e use Testar e sincronizar.' };
          }
          await this.modelSync.seedModels(
            provider.id,
            {
              name: provider.name,
              baseUrl: provider.baseUrl,
              authFields: provider.authFields,
            },
            provider.apiKey,
          );
          return { synced: true, provider: provider.name };
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          return { synced: false, provider: provider.name, error };
        }
      }),
    );
    const synced = results.filter((result) => result.synced).length;
    const failed = results
      .filter((result): result is { synced: false; provider: string; error: string } => !result.synced)
      .map(({ provider, error }) => ({ provider, error }));

    this.logger.info(`Completed syncing models: ${synced} synced, ${failed.length} failed`);
    return { synced, failed };
  }
}
