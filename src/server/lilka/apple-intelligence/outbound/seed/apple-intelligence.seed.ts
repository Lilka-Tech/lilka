import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryModelsByProviderUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case';
import { SyncProviderModelsUseCase } from '@/server/lilka/models/domain/use-cases/sync-provider-models.use-case';
import { UpdateModelUseCase } from '@/server/lilka/models/domain/use-cases/update-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { ApfelAvailabilityGuard } from '../../domain/services/apfel-availability-guard.service';
import { ApfelProcessManager } from '../../domain/services/apfel-process-manager.service';

const APPLE_INTELLIGENCE_MODEL_NAME = 'apple-intelligence';
const APPLE_INTELLIGENCE_CONTEXT_WINDOW = 5_000;

@Injectable()
export class AppleIntelligenceSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(AppleIntelligenceSeed.name)
    private readonly logger: PinoLogger,
    private readonly availabilityGuard: ApfelAvailabilityGuard,
    private readonly processManager: ApfelProcessManager,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly syncProviderModelsUseCase: SyncProviderModelsUseCase,
    private readonly queryModelsByProviderUseCase: QueryModelsByProviderUseCase,
    private readonly updateModelUseCase: UpdateModelUseCase,
  ) {}

  onApplicationBootstrap(): void {
    // Não aguardamos aqui de propósito: o apfel pode levar segundos para iniciar
    // (spawn + health check com backoff), e isso não deve atrasar o boot do Nest.
    this.seedAsync().catch((err) => {
      this.logger.warn(`Apple Intelligence seed failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async seedAsync(): Promise<void> {
    const available = await this.availabilityGuard.isAvailable();
    if (!available) {
      this.logger.info('Skipping Apple Intelligence seed: not available on this system');
      return;
    }

    await this.seedProvider();
  }

  private async seedProvider(): Promise<void> {
    const baseUrl = this.processManager.getBaseUrl();
    if (!baseUrl) {
      this.logger.warn('Cannot seed Apple Intelligence: no base URL available');
      return;
    }

    const existingProviders = await this.queryProvidersUseCase.execute();
    let provider = existingProviders.find((p) => p.name === ProviderName.APPLE_INTELLIGENCE);

    if (!provider) {
      provider = await this.createProviderUseCase.execute({
        name: ProviderName.APPLE_INTELLIGENCE,
        baseUrl,
      });
      this.logger.info(`Created Apple Intelligence provider with ID: ${provider.id}`);
    }

    await this.syncProviderModelsUseCase.execute(provider.id, [APPLE_INTELLIGENCE_MODEL_NAME]);

    const models = await this.queryModelsByProviderUseCase.execute(provider.id);
    const appleModel = models.find((m) => m.name === APPLE_INTELLIGENCE_MODEL_NAME);

    if (appleModel) {
      await this.updateModelUseCase.execute(appleModel.id, {
        contextWindow: APPLE_INTELLIGENCE_CONTEXT_WINDOW,
        supportsTools: false,
        supportsStreaming: true,
      });
      this.logger.info(`Configured apple-intelligence model: contextWindow=${APPLE_INTELLIGENCE_CONTEXT_WINDOW}, supportsTools=false`);
    }
  }
}
