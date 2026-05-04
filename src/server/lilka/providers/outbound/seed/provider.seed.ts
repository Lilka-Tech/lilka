import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ProviderService } from '../../domain/services/provider.service';
import { ALL_PROVIDER_CONFIGS } from './providers.config';

@Injectable()
export class ProvidersSeed implements OnApplicationBootstrap {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersService: ProviderService,
  ) {}

  onApplicationBootstrap() {
    this.seed();
  }

  async seed(): Promise<void> {
    const existingProviders = await this.providersService.queryProviders();

    for (const config of ALL_PROVIDER_CONFIGS) {
      this.logger.info(`Seeding ${config.name} provider`);
      const existingProvider = existingProviders.find((p) => p.name === config.name);

      if (existingProvider) {
        this.logger.info(`Provider '${config.name}' already exists, skipping creation.`);
      } else {
        const provider = await this.providersService.createProvider({
          name: config.name,
          baseUrl: config.baseUrl,
        });
        this.logger.info(`Created provider '${provider.name}' with ID: ${provider.id}`);
      }
    }
  }
}
