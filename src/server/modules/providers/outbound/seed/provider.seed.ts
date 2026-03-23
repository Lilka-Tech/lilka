import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelsSeed } from '@/server/modules/models/outbound/seed/models.seed';
import { ProviderService } from '../../domain/services/provider.service';
import { OPENCODE_CONFIG, OPENROUTER_CONFIG } from './configs/providers.config';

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
    await this.seedOpenCodeProvider();
    await this.seedOpenRouterProvider();
  }

  private async seedOpenCodeProvider(): Promise<void> {
    this.logger.info(`Seeding ${OPENCODE_CONFIG.name} provider`);

    const existingProviders = await this.providersService.queryProviders();
    const existingProvider = existingProviders.find((p) => p.name === OPENCODE_CONFIG.name);
    if (existingProvider) {
      this.logger.info(`Provider '${OPENCODE_CONFIG.name}' already exists, skipping creation.`);
      return;
    }
    const provider = await this.providersService.createProvider({
      name: OPENCODE_CONFIG.name,
      baseUrl: OPENCODE_CONFIG.baseUrl,
    });

    this.logger.info(`Created provider '${provider.name}' with ID: ${provider.id}`);

    await this.modelsSeed.seedModels(provider.id, OPENCODE_CONFIG);
  }

  private async seedOpenRouterProvider(): Promise<void> {
    this.logger.info(`Seeding ${OPENROUTER_CONFIG.name} provider`);

    const existingProviders = await this.providersService.queryProviders();
    const existingProvider = existingProviders.find((p) => p.name === OPENROUTER_CONFIG.name);

    if (existingProvider) {
      this.logger.info(`Provider '${OPENROUTER_CONFIG.name}' already exists, skipping creation.`);
      return;
    }

    const provider = await this.providersService.createProvider({
      name: OPENROUTER_CONFIG.name,
      baseUrl: OPENROUTER_CONFIG.baseUrl,
    });

    this.logger.info(`Created provider '${provider.name}' with ID: ${provider.id}`);

    await this.modelsSeed.seedModels(provider.id, OPENROUTER_CONFIG);
  }
}
