import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ProviderName } from '@/server/common/enums/provider-name.enum';
import { ModelsSeed } from '@/server/modules/models/outbound/seed/models.seed';
import { ProviderService } from '../../domain/services/provider.service';
import { ALL_PROVIDER_CONFIGS } from './configs/providers.config';

@Injectable()
export class ProvidersSeed implements OnApplicationBootstrap {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersService: ProviderService,
    private readonly modelsSeed: ModelsSeed,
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
          name: config.name as any,
          baseUrl: config.baseUrl,
        });
        this.logger.info(`Created provider '${provider.name}' with ID: ${provider.id}`);
        providerId = provider.id;
      }

      if (this.isUnauthenticatedProvider(config.name)) {
        await this.modelsSeed.seedModels(providerId, config);
      }
    }
  }

  private isUnauthenticatedProvider(providerName: string): boolean {
    return (
      providerName === ProviderName.OPENCODE
      || providerName === ProviderName.OPENROUTER
    );
  }
}
