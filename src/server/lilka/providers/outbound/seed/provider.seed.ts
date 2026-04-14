import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelCapabilitySeed } from '@/server/lilka/models/outbound/seed/model-capability.seed';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ProviderService } from '../../domain/services/provider.service';
import { ProviderClassifierService } from '../../domain/services/provider-classifier.service';
import { ALL_PROVIDER_CONFIGS } from './providers.config';

@Injectable()
export class ProvidersSeed implements OnApplicationBootstrap {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersService: ProviderService,
    private readonly modelsSeed: ModelsSeed,
    private readonly modelCapabilitySeed: ModelCapabilitySeed,
  ) {}

  onApplicationBootstrap() {
    this.seed();
  }

  async seed(): Promise<void> {
    const existingProviders = await this.providersService.queryProviders();

    for (const config of ALL_PROVIDER_CONFIGS) {
      this.logger.info(`Seeding ${config.name} provider`);
      const existingProvider = existingProviders.find((p) => p.name === config.name);

      let providerId: string;
      if (existingProvider) {
        this.logger.info(`Provider '${config.name}' already exists, skipping creation.`);
        providerId = existingProvider.id;
      } else {
        const provider = await this.providersService.createProvider({
          name: config.name,
          baseUrl: config.baseUrl,
        });
        this.logger.info(`Created provider '${provider.name}' with ID: ${provider.id}`);
        providerId = provider.id;
      }

      if (ProviderClassifierService.isUnauthenticatedProvider(config.name)) {
        await this.modelsSeed.seedModels(providerId, config);
      }
    }

    await this.modelCapabilitySeed.syncCapabilities();
  }
}
