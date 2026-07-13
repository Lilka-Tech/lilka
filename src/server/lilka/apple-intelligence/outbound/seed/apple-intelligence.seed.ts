import { Injectable, OnApplicationBootstrap } from "@nestjs/common";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { QueryModelsByProviderUseCase } from "@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case";
import { SyncProviderModelsUseCase } from "@/server/lilka/models/domain/use-cases/sync-provider-models.use-case";
import { UpdateModelUseCase } from "@/server/lilka/models/domain/use-cases/update-model.use-case";
import { CreateProviderUseCase } from "@/server/lilka/providers/domain/use-cases/create-provider.use-case";
import { QueryProvidersUseCase } from "@/server/lilka/providers/domain/use-cases/query-providers.use-case";
import { UpdateProviderUseCase } from "@/server/lilka/providers/domain/use-cases/update-provider.use-case";
import { ProviderName } from "@/server/shared/enums/ai/provider-name.enum";
import { ApfelAvailabilityGuard } from "../../domain/services/apfel-availability-guard.service";
import {
  type AppleIntelligenceModel,
  ApfelProcessManager,
} from "../../domain/services/apfel-process-manager.service";

@Injectable()
export class AppleIntelligenceSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(AppleIntelligenceSeed.name)
    private readonly logger: PinoLogger,
    private readonly availabilityGuard: ApfelAvailabilityGuard,
    private readonly processManager: ApfelProcessManager,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly updateProviderUseCase: UpdateProviderUseCase,
    private readonly syncProviderModelsUseCase: SyncProviderModelsUseCase,
    private readonly queryModelsByProviderUseCase: QueryModelsByProviderUseCase,
    private readonly updateModelUseCase: UpdateModelUseCase,
  ) {}

  onApplicationBootstrap(): void {
    // Não aguardamos aqui de propósito: o apfel pode levar segundos para iniciar
    // (spawn + health check com backoff), e isso não deve atrasar o boot do Nest.
    this.seedAsync().catch((err) => {
      this.logger.warn(
        `Apple Intelligence seed failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  private async seedAsync(): Promise<void> {
    const available = await this.availabilityGuard.isAvailable();
    if (!available) {
      this.logger.info(
        "Skipping Apple Intelligence seed: not available on this system",
      );
      return;
    }

    await this.seedProvider();
  }

  private async seedProvider(): Promise<void> {
    const baseUrl = this.processManager.getBaseUrl();
    if (!baseUrl) {
      this.logger.warn("Cannot seed Apple Intelligence: no base URL available");
      return;
    }

    const discoveredModels = await this.processManager.listModels();
    if (!discoveredModels.length) {
      this.logger.warn(
        "Cannot seed Apple Intelligence: no models discovered from apfel",
      );
      return;
    }

    const existingProviders = await this.queryProvidersUseCase.execute();
    let provider = existingProviders.find(
      (p) => p.name === ProviderName.APPLE_INTELLIGENCE,
    );

    if (!provider) {
      provider = await this.createProviderUseCase.execute({
        name: ProviderName.APPLE_INTELLIGENCE,
        baseUrl,
      });
      this.logger.info(
        `Created Apple Intelligence provider with ID: ${provider.id}`,
      );
    } else {
      await this.migrateLegacyModel(provider.id, discoveredModels);

      if (provider.baseUrl !== baseUrl) {
        provider =
          (await this.updateProviderUseCase.execute({
            id: provider.id,
            baseUrl,
          })) ?? provider;
        this.logger.info(
          `Updated Apple Intelligence provider base URL to ${baseUrl}`,
        );
      }
    }

    await this.syncProviderModelsUseCase.execute(
      provider.id,
      discoveredModels.map((model) => model.id),
    );

    const models = await this.queryModelsByProviderUseCase.execute(provider.id);
    for (const discoveredModel of discoveredModels) {
      const persistedModel = models.find(
        (model) => model.name === discoveredModel.id,
      );
      if (!persistedModel) {
        this.logger.warn(
          `Apple Intelligence model ${discoveredModel.id} was not persisted after synchronization`,
        );
        continue;
      }

      await this.updateModelUseCase.execute(persistedModel.id, {
        ...(discoveredModel.contextWindow
          ? { contextWindow: discoveredModel.contextWindow }
          : {}),
        supportsTools: discoveredModel.supportsTools,
        supportsStreaming: discoveredModel.supportsStreaming,
      });
    }

    this.logger.info(
      `Configured ${discoveredModels.length} Apple Intelligence model(s) from apfel discovery`,
    );
  }

  private async migrateLegacyModel(
    providerId: string,
    discoveredModels: AppleIntelligenceModel[],
  ): Promise<void> {
    if (discoveredModels.length !== 1) return;

    const [discoveredModel] = discoveredModels;
    const persistedModels =
      await this.queryModelsByProviderUseCase.execute(providerId);
    const legacyModel = persistedModels.find(
      (model) => model.name === ProviderName.APPLE_INTELLIGENCE,
    );

    if (
      !legacyModel ||
      persistedModels.some((model) => model.name === discoveredModel.id)
    )
      return;

    await this.updateModelUseCase.execute(legacyModel.id, {
      name: discoveredModel.id,
    });
    this.logger.info(
      `Migrated legacy Apple Intelligence model to ${discoveredModel.id}`,
    );
  }
}
