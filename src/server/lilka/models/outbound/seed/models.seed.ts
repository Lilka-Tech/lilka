import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
import { RetryHelper } from '@/server/shared/domain/helpers/retry.helper';
import { StringHelper } from '@/server/shared/domain/helpers/string.helper';
import { HttpPort } from '@/server/shared/ports/http.port';
import { SyncProviderModelsUseCase } from '../../domain/use-cases/sync-provider-models.use-case';

type ModelExtractor = (payload: Record<string, unknown>) => string[];

@Injectable()
export class ModelsSeed {
  constructor(
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly syncProviderModelsUseCase: SyncProviderModelsUseCase,
    private readonly retryHelper: RetryHelper,
    private readonly stringHelper: StringHelper,
  ) {}

  async seedModels(
    providerId: string,
    providerConfig: ProviderConfig,
    apiKey?: string,
  ): Promise<void> {
    try {
      this.logger.info(`Fetching models from ${providerConfig.name} API...`);

      const headers = this.buildProviderHeaders(providerConfig.name, apiKey);
      const discoveredModelNames = await this.fetchProviderModelNames(
        providerConfig,
        headers,
        apiKey,
      );
      if (discoveredModelNames === null) {
        return;
      }

      this.logger.info(
        `Found ${discoveredModelNames.length} models for ${providerConfig.name}, syncing...`,
      );

      const syncResult = await this.syncProviderModelsUseCase.execute(
        providerId,
        discoveredModelNames,
      );

      this.logger.info(
        `Synced ${providerConfig.name} models. created=${syncResult.created} removed=${syncResult.removed} deduplicated=${syncResult.deduplicated}`,
      );
    } catch (error) {
      this.logger.error({ error }, `Failed to fetch models from ${providerConfig.name} API.`);
    }
  }

  private buildProviderHeaders(
    providerName: ProviderName,
    apiKey?: string,
  ): Record<string, string> {
    if (!apiKey) return {};

    if (providerName === ProviderName.ANTHROPIC) {
      return {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      };
    }

    return { Authorization: `Bearer ${apiKey}` };
  }

  private async fetchProviderModelNames(
    providerConfig: ProviderConfig,
    headers: Record<string, string>,
    apiKey?: string,
  ): Promise<string[] | null> {
    if (providerConfig.name === ProviderName.REPLICATE) {
      return this.fetchReplicateModelNames(providerConfig, headers);
    }

    const query =
      providerConfig.name === ProviderName.GOOGLE && apiKey ? { key: apiKey } : undefined;
    const url = `${providerConfig.baseUrl}/models`;
    const response = await this.requestProviderEndpoint(providerConfig.name, url, headers, query);
    if (!response) return null;

    return this.extractProviderModelNames(providerConfig.name, response);
  }

  private async fetchReplicateModelNames(
    providerConfig: ProviderConfig,
    headers: Record<string, string>,
  ): Promise<string[] | null> {
    const discoveredNames = new Set<string>();
    let nextPageUrl: string | null = `${providerConfig.baseUrl}/models`;

    while (nextPageUrl) {
      const pageBody = await this.requestProviderEndpoint<ReplicateModelsResponse>(
        providerConfig.name,
        nextPageUrl,
        headers,
      );
      if (!pageBody) return null;

      const results = Array.isArray(pageBody.results) ? pageBody.results : [];
      for (const model of results) {
        const modelName = this.formatReplicateModelName(model);
        if (modelName) discoveredNames.add(modelName);
      }

      nextPageUrl = this.readNextPageUrl(pageBody.next);
    }

    return [...discoveredNames];
  }

  private async requestProviderEndpoint<T = unknown>(
    providerName: ProviderName,
    url: string,
    headers: Record<string, string>,
    query?: Record<string, string>,
  ): Promise<T | null> {
    const [response, error] = await this.retryHelper.withBackoff(
      () =>
        this.httpPort.get<T>({
          url,
          query,
          headers,
          timeout: 10000,
        }),
      { retries: 2, initialMs: 500 },
    );

    if (error || !response) {
      this.logger.warn(
        `Failed to fetch from ${providerName} API. Error: ${error?.message ?? 'unknown'}`,
      );
      return null;
    }

    if (response.statusCode !== 200) {
      this.logger.warn(`Failed to fetch from ${providerName} API. Status: ${response.statusCode}`);
      return null;
    }

    return response.body;
  }

  private formatReplicateModelName(model: { owner?: string; name?: string }): string | null {
    const owner = typeof model.owner === 'string' ? model.owner.trim() : '';
    const name = typeof model.name === 'string' ? model.name.trim() : '';
    if (!name) return null;

    return owner ? `${owner}/${name}` : name;
  }

  private readNextPageUrl(nextPage: unknown): string | null {
    if (typeof nextPage !== 'string') return null;
    const normalized = nextPage.trim();
    return normalized ? normalized : null;
  }

  private extractProviderModelNames(providerName: ProviderName, body: unknown): string[] {
    const payload = this.asRecord(body);
    if (!payload) return [];

    const extractor = this.modelExtractors[providerName] ?? this.defaultExtractor;
    return extractor(payload);
  }

  private readonly defaultExtractor: ModelExtractor = (payload) =>
    this.extractModelNamesFromList(payload.data ?? payload.models);

  private readonly modelExtractors: Partial<Record<ProviderName, ModelExtractor>> = {
    [ProviderName.ANTHROPIC]: (payload) =>
      this.extractModelNamesFromList(payload.data ?? payload.models),
    [ProviderName.GOOGLE]: (payload) => this.extractGoogleModelNames(payload.models),
    [ProviderName.COHERE]: (payload) => this.extractCohereModelNames(payload.models),
  };

  private extractGoogleModelNames(modelsField: unknown): string[] {
    if (!Array.isArray(modelsField)) return [];

    const names = modelsField
      .map((entry) => this.asRecord(entry))
      .map((entry) => (typeof entry?.name === 'string' ? entry.name.replace('models/', '') : ''));

    return this.stringHelper.uniqueNonEmpty(names);
  }

  private extractCohereModelNames(modelsField: unknown): string[] {
    if (!Array.isArray(modelsField)) return [];

    const names = modelsField
      .map((entry) => this.asRecord(entry))
      .map((entry) => (typeof entry?.name === 'string' ? entry.name : ''));

    return this.stringHelper.uniqueNonEmpty(names);
  }

  private extractModelNamesFromList(modelsField: unknown): string[] {
    if (!Array.isArray(modelsField)) return [];

    const names = modelsField
      .map((entry) => this.asRecord(entry))
      .map((entry) => (typeof entry?.id === 'string' ? entry.id : ''));

    return this.stringHelper.uniqueNonEmpty(names);
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }

    return value as Record<string, unknown>;
  }
}

interface ProviderConfig {
  name: ProviderName;
  baseUrl: string;
}

interface ReplicateModelsResponse {
  next?: string | null;
  results?: Array<{ owner?: string; name?: string }>;
}
