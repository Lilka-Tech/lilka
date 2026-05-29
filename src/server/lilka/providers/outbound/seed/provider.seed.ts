import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelCapabilitySeed } from '@/server/lilka/models/outbound/seed/model-capability.seed';
import { CreateProviderUseCase } from '../../domain/use-cases/create-provider.use-case';
import { QueryProvidersUseCase } from '../../domain/use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from '../../domain/use-cases/sync-all-models.use-case';
import { ALL_PROVIDER_CONFIGS } from './providers.config';

@Injectable()
export class ProvidersSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(ProvidersSeed.name)
    private readonly logger: PinoLogger,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly syncAllModelsUseCase: SyncAllModelsUseCase,
    private readonly modelCapabilitySeed: ModelCapabilitySeed,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.seed();
    const result = await this.syncAllModelsUseCase.execute();
    if (result.failed.length > 0) {
      this.logger.warn(`Model seed completed with failures: ${JSON.stringify(result.failed)}`);
    }
    await this.modelCapabilitySeed.syncCapabilities();
  }

  async seed(): Promise<void> {
    const existingProviders = await this.queryProvidersUseCase.execute();

    for (const config of ALL_PROVIDER_CONFIGS) {
      this.logger.info(`Seeding ${config.name} provider`);
      const existingProvider = existingProviders.find((p) => p.name === config.name);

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
