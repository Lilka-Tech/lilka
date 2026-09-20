import { ConflictException, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelCapabilitySeed } from '@/server/lilka/models/outbound/seed/model-capability.seed';
import { ProvidersRepository } from '../../domain/repositories/providers.repository';
import { isRemovedCustomProvider } from '../../domain/services/removed-custom-providers';
import { CreateProviderUseCase } from '../../domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '../../domain/use-cases/delete-provider.use-case';
import { SyncAllModelsUseCase } from '../../domain/use-cases/sync-all-models.use-case';
import { ALL_PROVIDER_CONFIGS } from './providers.config';

@Injectable()
export class ProvidersSeed implements OnApplicationBootstrap {
  /** Tracks the deferred model sync so shutdown and tests can await a settled state. */
  private backgroundSync?: Promise<void>;

  constructor(
    @InjectPinoLogger(ProvidersSeed.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    private readonly deleteProviderUseCase: DeleteProviderUseCase,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly syncAllModelsUseCase: SyncAllModelsUseCase,
    private readonly modelCapabilitySeed: ModelCapabilitySeed,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // Seeding provider rows is cheap and must finish before readiness so the
    // catalog exists. Model discovery and OpenRouter capability enrichment are
    // slow (hundreds of models per provider, a networked catalog fetch, and a
    // bulk update of every model), so they run after bootstrap instead of
    // blocking readiness. This also avoids flooding the Harness projection
    // subscriber with a mutation burst during startup.
    await this.seed();
    this.backgroundSync = this.syncModels();
  }

  /** Resolves once the deferred model sync settles. Exposed for tests and graceful shutdown. */
  whenModelsSynced(): Promise<void> {
    return this.backgroundSync ?? Promise.resolve();
  }

  private async syncModels(): Promise<void> {
    try {
      const result = await this.syncAllModelsUseCase.execute();
      if (result.failed.length > 0) {
        this.logger.warn(`Model seed completed with failures: ${JSON.stringify(result.failed)}`);
      }
      await this.modelCapabilitySeed.syncCapabilities();
    } catch (error) {
      this.logger.error({ error }, 'Background model sync failed');
    }
  }

  async seed(): Promise<void> {
    const existingProviders = await this.providersRepository.findAll();

    for (const provider of existingProviders) {
      if (!isRemovedCustomProvider(provider.name)) continue;
      this.logger.info(`Removing obsolete custom provider '${provider.name}'`);
      try {
        await this.deleteProviderUseCase.execute(provider.id);
      } catch (error) {
        // An obsolete provider whose models are still referenced by an agent,
        // preference, Harness, or an active execution must not abort startup.
        // Sharing a Harness that pins such a model is a legitimate state: keep
        // the provider in place, log the conflict, and let the service come up.
        // The reference guard still blocks explicit deletions via the router.
        if (error instanceof ConflictException) {
          this.logger.warn(`Skipping removal of obsolete custom provider '${provider.name}' (${provider.id}): ${error.message}`);
          continue;
        }
        throw error;
      }
    }

    const providersAfterCleanup = await this.providersRepository.findAll();

    for (const config of ALL_PROVIDER_CONFIGS) {
      this.logger.info(`Seeding ${config.name} provider`);
      const existingProvider = providersAfterCleanup.find((p) => p.name === config.name);

      if (existingProvider) {
        this.logger.info(`Provider '${config.name}' already exists, skipping creation.`);
      } else {
        const provider = await this.createProviderUseCase.execute({
          name: config.name,
          baseUrl: config.baseUrl,
        });
        this.logger.info(`Created provider '${provider.name}' with ID: ${provider.id}`);
      }
    }
  }
}
