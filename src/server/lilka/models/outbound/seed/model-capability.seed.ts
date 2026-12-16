import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { OPENROUTER_CONFIG } from '@/server/lilka/providers/outbound/seed/providers.config';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import { isJevFamily, JEV_OUTPUT_MODALITIES } from '../../domain/services/jev-family';
import { classifyModelInteractionKind } from '../../domain/services/model-kind-classifier';
import { BulkUpdateCapabilitiesUseCase, type ModelCapabilityUpdate } from '../../domain/use-cases/bulk-update-capabilities.use-case';
import { QueryModelsUseCase } from '../../domain/use-cases/query-models.use-case';
import { OpenRouterProviderMap } from './openrouter-provider-map.config';

const OPENROUTER_MODELS_URL = `${OPENROUTER_CONFIG.baseUrl}/models`;

interface OpenRouterModel {
  id: string;
  architecture?: {
    // biome-ignore lint/style/useNamingConvention: OpenRouter API response field
    input_modalities?: string[];
    // biome-ignore lint/style/useNamingConvention: OpenRouter API response field
    output_modalities?: string[];
  };
  pricing?: {
    prompt?: string;
    completion?: string;
    // biome-ignore lint/style/useNamingConvention: OpenRouter API response field
    input_cache_read?: string;
  };
}

interface OpenRouterResponse {
  data: OpenRouterModel[];
}

@Injectable()
export class ModelCapabilitySeed {
  constructor(
    @InjectPinoLogger(ModelCapabilitySeed.name)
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
        const inferredKind = classifyModelInteractionKind(local.name, providerName, match?.id ?? local.openRouterId);
        const jev = inferredKind === 'choice' || isJevFamily(local.name, local.openRouterId, match?.id);
        const nonGenerativeKind = inferredKind !== 'generative' && local.interactionKind !== inferredKind ? inferredKind : undefined;
        if (!match && !jev && !nonGenerativeKind) continue;

        const pricing = providerName === OPENROUTER_CONFIG.name && match?.id === local.name ? match?.pricing : undefined;
        updates.push({
          id: local.id,
          openRouterId: match?.id ?? local.openRouterId ?? local.name,
          inputModalities: match?.architecture?.input_modalities ?? local.inputModalities ?? [],
          outputModalities: jev ? [...JEV_OUTPUT_MODALITIES] : (match?.architecture?.output_modalities ?? local.outputModalities ?? []),
          pricePerMTokensIn: this.parsePricePerMTokens(pricing?.prompt),
          pricePerMTokensOut: this.parsePricePerMTokens(pricing?.completion),
          pricePerMTokensCachedIn: this.parsePricePerMTokens(pricing?.input_cache_read),
          ...(jev
            ? {
                interactionKind: 'choice' as const,
                supportsTools: false,
                supportsStreaming: false,
              }
            : nonGenerativeKind
              ? {
                  interactionKind: nonGenerativeKind,
                  supportsTools: false,
                  supportsStreaming: false,
                }
              : {}),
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
    const direct = lookup.get(modelName);
    if (direct) {
      return direct;
    }

    const exactId = OpenRouterProviderMap.toId(providerName, modelName);
    if (exactId) {
      const exact = lookup.get(exactId);
      if (exact) return exact;
    }

    for (const [id, model] of lookup) {
      const suffix = id.split('/').slice(1).join('/');
      if (suffix === modelName) {
        return model;
      }
    }

    return null;
  }

  private parsePricePerMTokens(value?: string): number | undefined {
    if (!value) return undefined;
    const perToken = Number.parseFloat(value);
    if (!Number.isFinite(perToken)) return undefined;
    return perToken * 1_000_000;
  }
}
