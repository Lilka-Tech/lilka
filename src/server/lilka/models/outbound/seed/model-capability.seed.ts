import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { HttpPort } from '@/server/shared/ports/http.port';
import type { ModelCapabilityUpdate } from '../../domain/types/model.type';
import { BulkUpdateCapabilitiesUseCase } from '../../domain/use-cases/bulk-update-capabilities.use-case';
import { QueryModelsUseCase } from '../../domain/use-cases/query-models.use-case';
import { OpenRouterProviderMap } from './openrouter-provider-map.config';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';

interface OpenRouterModel {
  id: string;
  architecture?: {
    // biome-ignore lint/style/useNamingConvention: OpenRouter API response field
    input_modalities?: string[];
    // biome-ignore lint/style/useNamingConvention: OpenRouter API response field
    output_modalities?: string[];
  };
}

interface OpenRouterResponse {
  data: OpenRouterModel[];
}

@Injectable()
export class ModelCapabilitySeed {
  constructor(
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly bulkUpdateCapabilitiesUseCase: BulkUpdateCapabilitiesUseCase,
  ) {}

  async syncCapabilities(): Promise<void> {
    try {
      this.logger.info('Fetching model capabilities from OpenRouter...');

      const openRouterModels = await this.fetchOpenRouterModels();
      if (!openRouterModels) return;

      const openRouterLookup = this.buildLookup(openRouterModels);
      const localModels = await this.queryModelsUseCase.execute();

      const updates: ModelCapabilityUpdate[] = [];

      for (const local of localModels) {
        const providerName = local.provider?.name;
        if (!providerName) continue;

        const match = this.findMatch(providerName, local.name, openRouterLookup);
        if (!match) continue;

        updates.push({
          id: local.id,
          openRouterId: match.id,
          inputModalities: match.architecture?.input_modalities ?? [],
          outputModalities: match.architecture?.output_modalities ?? [],
        });
      }

      if (updates.length > 0) {
        await this.bulkUpdateCapabilitiesUseCase.execute(updates);
      }

      this.logger.info(`Synced capabilities for ${updates.length} models from OpenRouter.`);
    } catch (error) {
      this.logger.error({ error }, 'Failed to sync model capabilities from OpenRouter.');
    }
  }

  private async fetchOpenRouterModels(): Promise<OpenRouterModel[] | null> {
    const [response, error] = await this.httpPort.get<OpenRouterResponse>({
      url: OPENROUTER_MODELS_URL,
      timeout: 15000,
    });

    if (error || !response) {
      this.logger.warn(`OpenRouter API request failed: ${error?.message ?? 'unknown'}`);
      return null;
    }

    if (response.statusCode !== 200) {
      this.logger.warn(`OpenRouter API returned status ${response.statusCode}`);
      return null;
    }

    return response.body?.data ?? null;
  }

  private buildLookup(models: OpenRouterModel[]): Map<string, OpenRouterModel> {
    const lookup = new Map<string, OpenRouterModel>();
    for (const model of models) {
      lookup.set(model.id, model);
    }
    return lookup;
  }

  private findMatch(providerName: string, modelName: string, lookup: Map<string, OpenRouterModel>): OpenRouterModel | null {
    // 1. Direct lookup: model name is already a full OpenRouter ID (e.g. openrouter provider stores "xiaomi/mimo-v2-omni")
    const direct = lookup.get(modelName);
    if (direct) {
      return direct;
    }

    const exactId = OpenRouterProviderMap.toId(providerName, modelName);
    if (exactId) {
      const exact = lookup.get(exactId);
      if (exact) return exact;
    }

    // 3. Fuzzy: match by model name suffix across all OpenRouter entries
    for (const [id, model] of lookup) {
      const suffix = id.split('/').slice(1).join('/');
      if (suffix === modelName) {
        return model;
      }
    }

    return null;
  }
}
