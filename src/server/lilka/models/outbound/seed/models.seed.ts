import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import type { ProviderSeedConfig } from '@/server/lilka/providers/outbound/seed/providers.config';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { RetryHelper } from '@/server/shared/helpers/retry.helper';
import { StringHelper } from '@/server/shared/helpers/string.helper';
import { serverMessage } from '@/server/shared/i18n/server-messages';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import type { ProviderAuthField } from '@/server/shared/types/ai-provider.type';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ModelsRepository } from '../../domain/repositories/models.repository';
import { SyncProviderModelsUseCase } from '../../domain/use-cases/sync-provider-models.use-case';

type ModelExtractor = (payload: Record<string, unknown>) => string[];

const WHISPER_LOCAL_MODEL_NAMES = ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'] as const;

@Injectable()
export class ModelsSeed {
  constructor(
    @InjectPinoLogger(ModelsSeed.name)
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly syncProviderModelsUseCase: SyncProviderModelsUseCase,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async seedModels(providerId: string, providerConfig: ProviderSeedConfig, apiKey?: string): Promise<Result<void>> {
    if (providerConfig.name === ProviderName.TYPESAFE) {
      return ResultHelper.execute(async () => {
        const jev = (await this.modelsRepository.findByProvider(providerId)).find((model) => model.name === 'jev-latest');
        if (!jev) {
          await this.modelsRepository.create({
            providerId,
            name: 'jev-latest',
            interactionKind: 'choice',
            outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
            supportsTools: false,
            supportsStreaming: false,
          });
          return;
        }
        if (
          jev.interactionKind !== 'choice' ||
          jev.supportsTools ||
          jev.supportsStreaming ||
          !['decision:choice', 'decision:noul', 'decision:score'].every((kind) => jev.outputModalities?.includes(kind))
        ) {
          await this.modelsRepository.update(jev.id, {
            interactionKind: 'choice',
            outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
            supportsTools: false,
            supportsStreaming: false,
          });
        }
      });
    }

    if (providerConfig.name === ProviderName.WHISPER_LOCAL) {
      return ResultHelper.execute(async () => {
        const existing = await this.modelsRepository.findByProvider(providerId);
        const byName = new Map(existing.map((model) => [model.name, model]));
        for (const modelName of WHISPER_LOCAL_MODEL_NAMES) {
          const found = byName.get(modelName);
          if (!found) {
            await this.modelsRepository.create({
              providerId,
              name: modelName,
              interactionKind: 'transcription',
              inputModalities: ['audio'],
              outputModalities: ['text', 'transcription'],
              supportsTools: false,
              supportsStreaming: false,
            });
            continue;
          }
          if (
            found.interactionKind !== 'transcription' ||
            found.supportsTools ||
            found.supportsStreaming ||
            !found.outputModalities?.includes('transcription')
          ) {
            await this.modelsRepository.update(found.id, {
              interactionKind: 'transcription',
              inputModalities: ['audio'],
              outputModalities: ['text', 'transcription'],
              supportsTools: false,
              supportsStreaming: false,
            });
          }
        }
      });
    }

    this.logger.info(`Fetching models from ${providerConfig.name} API...`);

    return ResultHelper.execute(async () => {
      const authConfig = this.buildProviderAuth(providerConfig, apiKey);
      const discoveredModelNames = await this.fetchProviderModelNames(providerConfig, authConfig.headers, authConfig.query, apiKey);
      if (discoveredModelNames === null) {
        return;
      }

      this.logger.info(`Found ${discoveredModelNames.length} models for ${providerConfig.name}, syncing...`);

      const syncResult = await this.syncProviderModelsUseCase.execute(providerId, discoveredModelNames, providerConfig.name);

      this.logger.info(
        `Synced ${providerConfig.name} models. created=${syncResult.created} removed=${syncResult.removed} deduplicated=${syncResult.deduplicated}`,
      );

      // Enrich models with provider-specific metadata (context window, capabilities, etc.)
      await this.enrichModelsMetadata(providerId, providerConfig);
    });
  }

  /** No inference: prove this endpoint distinguishes candidate from random invalid auth. */
  async testCandidateAuthentication(providerConfig: ProviderSeedConfig, apiKey: string): Promise<boolean> {
    // Existing custom credentials would mask the candidate, so cannot prove it.
    if (providerConfig.authFields?.some((field) => field.value.trim())) return false;
    if (providerConfig.name === ProviderName.TYPESAFE || ProviderClassifier.isLocal(providerConfig.name)) return false;
    let endpoint = `${providerConfig.baseUrl}/models`;
    const isOpenRouter = providerConfig.name === ProviderName.OPENROUTER;
    if (isOpenRouter) {
      try {
        const base = new URL(providerConfig.baseUrl);
        if (
          base.origin !== 'https://openrouter.ai' ||
          base.pathname.replace(/\/$/, '') !== '/api/v1' ||
          base.username ||
          base.password ||
          base.search ||
          base.hash
        )
          return false;
        endpoint = new URL('key', `${base.href.replace(/\/$/, '')}/`).href;
      } catch {
        return false;
      }
    }
    const probe = async (key: string) => {
      const auth = this.buildProviderAuth(providerConfig, key);
      const query = {
        ...(providerConfig.name === ProviderName.GOOGLE ? { key } : {}),
        ...(auth.query ?? {}),
      };
      const [response, error] = await this.httpPort.get({
        url: endpoint,
        headers: auth.headers,
        query: Object.keys(query).length ? query : undefined,
        timeout: 8000,
        failureLogLevel: 'debug',
      });
      if (error || !response) return null;
      if (isOpenRouter && response.statusCode === 200) {
        const body = this.asRecord(response.body);
        if (!body || !this.asRecord(body.data)) return null;
      }
      return response.statusCode;
    };
    try {
      const candidateStatus = await probe(apiKey);
      if (candidateStatus !== 200) return false;
      const invalidStatus = await probe(`lilka-invalid-${randomUUID()}`);
      return invalidStatus === 401 || invalidStatus === 403;
    } catch {
      return false;
    }
  }

  async testProviderConnection(providerConfig: ProviderSeedConfig, apiKey?: string): Promise<{ ok: true; modelCount: number } | { ok: false; error: string }> {
    const hasConfiguredAuth = Boolean(apiKey?.trim()) || (providerConfig.authFields?.some((field) => field.value.trim()) ?? false);
    const isLocal = ProviderClassifier.isLocal(providerConfig.name);

    if (!hasConfiguredAuth && !isLocal && ProviderClassifier.needsApiKey(providerConfig.name)) {
      return {
        ok: false,
        error: serverMessage('errors.models.configureAnApiKeyOrAuthenticationFields'),
      };
    }

    if (providerConfig.name === ProviderName.TYPESAFE) {
      return this.testTypesafeConnection(apiKey);
    }

    if (providerConfig.name === ProviderName.WHISPER_LOCAL) {
      return { ok: true, modelCount: WHISPER_LOCAL_MODEL_NAMES.length };
    }

    const authConfig = this.buildProviderAuth(providerConfig, apiKey);
    let diagnostic = 'Não foi possível acessar o endpoint de modelos do provider.';
    const discoveredModelNames = await this.fetchProviderModelNames(providerConfig, authConfig.headers, authConfig.query, apiKey, (message) => {
      diagnostic = message;
    });

    if (discoveredModelNames === null) {
      return { ok: false, error: diagnostic };
    }

    return { ok: true, modelCount: discoveredModelNames.length };
  }

  private async testTypesafeConnection(apiKey?: string): Promise<{ ok: true; modelCount: number } | { ok: false; error: string }> {
    const key = apiKey?.trim();
    if (!key)
      return {
        ok: false,
        error: serverMessage('errors.models.configureAnApiKeyOrAuthenticationFields'),
      };
    try {
      const response = await fetch('https://api.typesafe.ai/v1/systemone', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'jev-latest',
          state: { summary: 'lilka-provider-test' },
          questions: {},
        }),
      });
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: 'Invalid TypeSafe API key.' };
      }
      if (response.ok || response.status === 400 || response.status === 422) {
        return { ok: true, modelCount: 1 };
      }
      return {
        ok: false,
        error: `TypeSafe API returned HTTP ${response.status}.`,
      };
    } catch {
      return { ok: false, error: 'Could not reach the TypeSafe API.' };
    }
  }

  private buildProviderAuth(providerConfig: ProviderSeedConfig, apiKey?: string): { headers: Record<string, string>; query?: Record<string, string> } {
    const customAuth = this.buildCustomAuth(providerConfig.authFields);
    if (Object.keys(customAuth.headers).length || customAuth.query) return customAuth;

    if (!apiKey) return { headers: {} };

    if (providerConfig.name === ProviderName.ANTHROPIC) {
      return {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      };
    }

    // biome-ignore lint/style/useNamingConvention: HTTP header name contract
    return { headers: { Authorization: `Bearer ${apiKey}` } };
  }

  private buildCustomAuth(authFields?: ProviderAuthField[]): {
    headers: Record<string, string>;
    query?: Record<string, string>;
  } {
    const headers: Record<string, string> = {};
    const query: Record<string, string> = {};

    for (const field of authFields ?? []) {
      const value = `${field.prefix ?? ''}${field.value}`;
      if (field.target === AuthFieldTarget.HEADER) headers[field.name] = value;
      if (field.target === AuthFieldTarget.QUERY) query[field.name] = value;
    }

    return {
      headers,
      query: Object.keys(query).length ? query : undefined,
    };
  }

  private async fetchProviderModelNames(
    providerConfig: ProviderSeedConfig,
    headers: Record<string, string>,
    queryAuth?: Record<string, string>,
    apiKey?: string,
    onFailure?: (message: string) => void,
  ): Promise<string[] | null> {
    if (providerConfig.name === ProviderName.REPLICATE) {
      return this.fetchReplicateModelNames(providerConfig, headers, onFailure);
    }

    const query = {
      ...(providerConfig.name === ProviderName.GOOGLE && apiKey ? { key: apiKey } : {}),
      ...(queryAuth ?? {}),
    };
    const url = `${providerConfig.baseUrl}/models`;
    const response = await this.requestProviderEndpoint(providerConfig.name, url, headers, Object.keys(query).length ? query : undefined, onFailure);
    if (!response) return null;

    const payload = this.asRecord(response);
    if (!payload || !Array.isArray(payload.data ?? payload.models)) {
      onFailure?.('Resposta inválida: o endpoint não retornou uma lista de modelos.');
      return null;
    }
    return this.extractProviderModelNames(providerConfig.name, response);
  }

  private async fetchReplicateModelNames(
    providerConfig: ProviderSeedConfig,
    headers: Record<string, string>,
    onFailure?: (message: string) => void,
  ): Promise<string[] | null> {
    const discoveredNames = new Set<string>();
    let nextPageUrl: string | null = `${providerConfig.baseUrl}/models`;

    while (nextPageUrl) {
      const pageBody = await this.requestProviderEndpoint<ReplicateModelsResponse>(providerConfig.name, nextPageUrl, headers, undefined, onFailure);
      if (!pageBody) return null;

      if (!Array.isArray(pageBody.results)) {
        onFailure?.('Resposta inválida: o endpoint não retornou uma lista de modelos.');
        return null;
      }
      const results = pageBody.results;
      for (const model of results) {
        const modelName = this.formatReplicateModelName(model);
        if (modelName) discoveredNames.add(modelName);
      }

      nextPageUrl = this.readNextPageUrl(pageBody.next);
    }

    return [...discoveredNames];
  }

  private async requestProviderEndpoint<T = unknown>(
    providerName: string,
    url: string,
    headers: Record<string, string>,
    query?: Record<string, string>,
    onFailure?: (message: string) => void,
  ): Promise<T | null> {
    const isLocalProvider = ProviderClassifier.isLocal(providerName);
    const [response, error] = await RetryHelper.withBackoff(
      async () => {
        const [httpResponse, httpError] = await this.httpPort.get<T>({
          url,
          query,
          headers,
          timeout: 10000,
          failureLogLevel: isLocalProvider ? 'debug' : 'error',
        });

        if (httpError) {
          throw httpError;
        }

        if (!httpResponse) {
          throw new Error('empty response');
        }

        return httpResponse;
      },
      { maxRetries: isLocalProvider ? 0 : 2, initialDelayMs: 500 },
    );

    if (error || !response) {
      const timeout = /timeout|timed out|abort/i.test(`${error?.name ?? ''} ${error?.message ?? ''}`);
      onFailure?.(
        error instanceof SyntaxError
          ? 'Resposta inválida: o endpoint retornou conteúdo que não é JSON válido.'
          : timeout
            ? 'Tempo limite ao acessar o provider. Verifique o serviço e tente novamente.'
            : 'Serviço indisponível: não foi possível conectar ao provider. Verifique o endereço e se o serviço está iniciado.',
      );
      this.logProviderFetchFailure(providerName, `Error: ${error?.message ?? 'unknown'}`);
      return null;
    }

    if (response.statusCode !== 200) {
      const status = response.statusCode;
      onFailure?.(
        status === 401 || status === 403
          ? `Autenticação recusada (HTTP ${status}). Revise as credenciais configuradas.`
          : status === 404
            ? 'Endpoint de modelos não encontrado (HTTP 404). Revise a URL base.'
            : `Provider retornou HTTP ${status}. Verifique a disponibilidade do serviço.`,
      );
      this.logProviderFetchFailure(providerName, `Status: ${response.statusCode}`);
      return null;
    }

    return response.body;
  }

  private logProviderFetchFailure(providerName: string, reason: string): void {
    const message = `Failed to fetch from ${providerName} API. ${reason}`;
    if (ProviderClassifier.isLocal(providerName)) {
      this.logger.debug(message);
      return;
    }

    this.logger.warn(message);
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

  private extractProviderModelNames(providerName: string, body: unknown): string[] {
    const payload = this.asRecord(body);
    if (!payload) return [];

    const extractor = this.modelExtractors[providerName as ProviderName] ?? this.defaultExtractor;
    return extractor(payload);
  }

  private readonly defaultExtractor: ModelExtractor = (payload) => this.extractModelNamesFromList(payload.data ?? payload.models);

  private readonly modelExtractors: Partial<Record<ProviderName, ModelExtractor>> = {
    [ProviderName.ANTHROPIC]: (payload) => this.extractModelNamesFromList(payload.data ?? payload.models),
    [ProviderName.GOOGLE]: (payload) => this.extractGoogleModelNames(payload.models),
    [ProviderName.COHERE]: (payload) => this.extractCohereModelNames(payload.models),
  };

  private extractGoogleModelNames(modelsField: unknown): string[] {
    if (!Array.isArray(modelsField)) return [];

    const names = modelsField.map((entry) => this.asRecord(entry)).map((entry) => (typeof entry?.name === 'string' ? entry.name.replace('models/', '') : ''));

    return StringHelper.uniqueNonEmpty(names);
  }

  private extractCohereModelNames(modelsField: unknown): string[] {
    if (!Array.isArray(modelsField)) return [];

    const names = modelsField.map((entry) => this.asRecord(entry)).map((entry) => (typeof entry?.name === 'string' ? entry.name : ''));

    return StringHelper.uniqueNonEmpty(names);
  }

  private extractModelNamesFromList(modelsField: unknown): string[] {
    if (!Array.isArray(modelsField)) return [];

    const names = modelsField.map((entry) => this.asRecord(entry)).map((entry) => (typeof entry?.id === 'string' ? entry.id : ''));

    return StringHelper.uniqueNonEmpty(names);
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }

    return value as Record<string, unknown>;
  }

  private async enrichModelsMetadata(providerId: string, providerConfig: ProviderSeedConfig): Promise<void> {
    if (providerConfig.name === ProviderName.LMSTUDIO) {
      await this.enrichLmStudioModels(providerId, providerConfig);
    }
    // Other local providers (ollama, etc.) can be added here in the future
  }

  private async enrichLmStudioModels(providerId: string, providerConfig: ProviderSeedConfig): Promise<void> {
    const baseUrl = providerConfig.baseUrl.replace('/v1', '');
    const nativeUrl = `${baseUrl}/api/v0/models`;

    const [response] = await RetryHelper.withBackoff(
      async () => {
        const [httpResponse, httpError] = await this.httpPort.get<LmStudioModelsResponse>({
          url: nativeUrl,
          headers: {},
          timeout: 5000,
          failureLogLevel: 'debug',
        });
        if (httpError) throw httpError;
        if (!httpResponse || httpResponse.statusCode !== 200) throw new Error(`LM Studio native API returned ${httpResponse?.statusCode ?? 'no response'}`);
        return httpResponse;
      },
      { maxRetries: 0, initialDelayMs: 0 },
    );

    if (!response?.body?.data || !Array.isArray(response.body.data)) {
      this.logger.debug('LM Studio native API (/api/v0/models) not available, skipping metadata enrichment');
      return;
    }

    const existingModels = await this.modelsRepository.findByProvider(providerId);
    const modelsByName = new Map(existingModels.map((model) => [model.name, model]));
    let enriched = 0;

    for (const lmModel of response.body.data as LmStudioModelEntry[]) {
      if (!lmModel.id || typeof lmModel.id !== 'string') continue;
      const existingModel = modelsByName.get(lmModel.id);
      if (!existingModel) continue;

      const contextWindow =
        typeof lmModel.loaded_context_length === 'number'
          ? lmModel.loaded_context_length
          : typeof lmModel.max_context_length === 'number'
            ? lmModel.max_context_length
            : undefined;

      const supportsTools = Array.isArray(lmModel.capabilities) && lmModel.capabilities.includes('tool_use');
      const supportsVision = (Array.isArray(lmModel.capabilities) && lmModel.capabilities.includes('vision')) || lmModel.type === 'vlm';
      const isEmbedding = lmModel.type === 'embeddings';
      const nextInputs =
        !existingModel.capabilitiesManualOverride && supportsVision ? [...new Set([...(existingModel.inputModalities ?? ['text']), 'image'])] : undefined;
      const nextInteractionKind = !existingModel.capabilitiesManualOverride && isEmbedding ? ('embedding' as const) : undefined;
      const nextOutputs = !existingModel.capabilitiesManualOverride && isEmbedding ? ['embedding'] : undefined;

      const needsUpdate =
        (contextWindow !== undefined && existingModel.contextWindow !== contextWindow) ||
        supportsTools !== existingModel.supportsTools ||
        (nextInputs !== undefined && JSON.stringify(nextInputs) !== JSON.stringify(existingModel.inputModalities ?? [])) ||
        (nextInteractionKind !== undefined && existingModel.interactionKind !== nextInteractionKind);

      if (needsUpdate) {
        await this.modelsRepository.update(existingModel.id, {
          ...(contextWindow !== undefined ? { contextWindow } : {}),
          supportsTools: isEmbedding ? false : supportsTools,
          ...(isEmbedding ? { supportsStreaming: false } : {}),
          ...(nextInputs !== undefined ? { inputModalities: nextInputs } : {}),
          ...(nextOutputs !== undefined ? { outputModalities: nextOutputs } : {}),
          ...(nextInteractionKind !== undefined ? { interactionKind: nextInteractionKind } : {}),
        });
        enriched += 1;
      }
    }

    if (enriched > 0) {
      this.logger.info(`Enriched ${enriched} LM Studio models with native metadata (context window, capabilities)`);
    }
  }
}

interface ReplicateModelsResponse {
  next?: string | null;
  results?: Array<{ owner?: string; name?: string }>;
}

interface LmStudioModelsResponse {
  data?: LmStudioModelEntry[];
  object?: string;
}

interface LmStudioModelEntry {
  id?: string;
  object?: string;
  type?: string;
  publisher?: string;
  arch?: string;
  // biome-ignore lint/style/useNamingConvention: LM Studio API schema
  compatibility_type?: string;
  quantization?: string;
  state?: string;
  // biome-ignore lint/style/useNamingConvention: LM Studio API schema
  max_context_length?: number;
  // biome-ignore lint/style/useNamingConvention: LM Studio API schema
  loaded_context_length?: number;
  capabilities?: string[];
}
