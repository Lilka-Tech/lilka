import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { UserSettingsRepository } from '@/server/lilka/user-settings/domain/repositories/user-settings.repository';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { modelHasCapability } from '@/shared/models/model-capabilities';

export type EmbeddingBackend = 'ollama' | 'openai-compatible';

export interface EffectiveEmbeddingConfig {
  modelId: string | null;
  model: string | null;
  providerId: string | null;
  providerName: string | null;
  credentialId: string | null;
  backend: EmbeddingBackend | null;
  baseUrl: string | null;
}

export interface EmbeddingConfigOverride {
  modelId?: string | null;
  credentialId?: string | null;
}

export interface EmbeddingTestResult {
  available: boolean;
  backend: EmbeddingBackend | null;
  model: string | null;
  dimension: number | null;
  latencyMs: number;
  error: string | null;
}

const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

@Injectable()
export class LocalEmbeddingProviderService {
  private readonly envModel = process.env.LILKA_EMBEDDING_MODEL ?? 'nomic-embed-text';

  constructor(
    @Optional() private readonly userSettings?: UserSettingsRepository,
    @Optional() private readonly providers?: ProvidersRepository,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  /** Fallback/default model string kept for synchronous callers and tests. */
  get model(): string {
    return this.envModel;
  }

  async getEffectiveConfig(override?: EmbeddingConfigOverride): Promise<EffectiveEmbeddingConfig> {
    const saved = await this.userSettings?.findFirstWithPreferences().catch(() => null);
    const savedEmbedding = saved?.defaultCapabilityModels?.embeddings;
    const modelId = (override?.modelId !== undefined ? override.modelId : (saved?.embeddingModelId ?? savedEmbedding?.modelId))?.trim() || null;
    const credentialId =
      (override?.credentialId !== undefined ? override.credentialId : (saved?.embeddingCredentialId ?? savedEmbedding?.credentialId))?.trim() || null;

    if (!modelId || !this.dataSource) {
      return {
        modelId: null,
        model: null,
        providerId: null,
        providerName: null,
        credentialId: null,
        backend: null,
        baseUrl: null,
      };
    }

    const entity = await this.dataSource
      .getRepository(ModelEntity)
      .findOne({
        where: { id: modelId as UUID },
        relations: { provider: true },
      })
      .catch(() => null);

    if (!entity?.provider || !modelHasCapability(entity, 'embeddings')) {
      return {
        modelId,
        model: null,
        providerId: null,
        providerName: null,
        credentialId,
        backend: null,
        baseUrl: null,
      };
    }

    const isOllama = entity.provider.name === ProviderName.OLLAMA;
    const backend: EmbeddingBackend = isOllama ? 'ollama' : 'openai-compatible';
    const rawBaseUrl = entity.provider.baseUrl?.trim() || (isOllama ? DEFAULT_OLLAMA_BASE_URL : '');

    return {
      modelId: entity.id,
      model: entity.name,
      providerId: entity.provider.id,
      providerName: entity.provider.name,
      credentialId,
      backend,
      baseUrl: rawBaseUrl.replace(/\/+$/, '') || null,
    };
  }

  async activeModelKey(override?: EmbeddingConfigOverride): Promise<string> {
    const config = await this.getEffectiveConfig(override);
    if (!config.model) return '';
    if (config.backend === 'ollama') return `ollama:${config.model}`;
    return `openai:${config.providerId ?? config.baseUrl ?? 'unknown'}:${config.model}`;
  }

  async embedMany(input: string[], override?: EmbeddingConfigOverride): Promise<number[][] | null> {
    if (input.length === 0) return [];
    const result = await this.embedManyDetailed(input, override);
    return result.vectors;
  }

  async testConnection(override?: EmbeddingConfigOverride): Promise<EmbeddingTestResult> {
    const startedAt = Date.now();
    const config = await this.getEffectiveConfig(override);
    const detailed = await this.embedManyDetailed(['health check'], override);
    const dimension = detailed.vectors?.[0]?.length ?? null;
    return {
      available: Boolean(dimension && dimension > 0),
      backend: config.backend,
      model: config.model,
      dimension,
      latencyMs: Date.now() - startedAt,
      error: detailed.error,
    };
  }

  async health(): Promise<{ available: boolean; model: string }> {
    const result = await this.testConnection();
    return { available: result.available, model: result.model ?? '' };
  }

  private async embedManyDetailed(input: string[], override?: EmbeddingConfigOverride): Promise<{ vectors: number[][] | null; error: string | null }> {
    const config = await this.getEffectiveConfig(override);
    if (!config.model || !config.backend) {
      return {
        vectors: null,
        error: 'Nenhum modelo de embeddings selecionado. Cadastre um modelo em Console › Models › Embeddings e selecione-o aqui.',
      };
    }
    if (config.backend === 'openai-compatible') {
      return this.embedOpenAiCompatible(input, config);
    }
    return this.embedOllama(input, config);
  }

  private async embedOllama(input: string[], config: EffectiveEmbeddingConfig): Promise<{ vectors: number[][] | null; error: string | null }> {
    let url: URL;
    try {
      const root = (config.baseUrl || DEFAULT_OLLAMA_BASE_URL).replace(/\/+$/, '').replace(/\/v1$/i, '');
      url = new URL(`${root}/api/embed`);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch {
      return {
        vectors: null,
        error: 'URL do Ollama inválida em Console › Providers.',
      };
    }

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: config.model, input }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        return {
          vectors: null,
          error: `Ollama retornou HTTP ${response.status}. Verifique se o modelo "${config.model}" está baixado.`,
        };
      }
      const payload = (await response.json()) as { embeddings?: number[][] };
      const validated = this.validateVectors(payload.embeddings, input.length);
      if (!validated)
        return {
          vectors: null,
          error: 'Resposta de embeddings inválida do Ollama.',
        };
      return { vectors: validated, error: null };
    } catch (error) {
      return {
        vectors: null,
        error: error instanceof Error ? error.message : 'Não foi possível conectar ao Ollama.',
      };
    }
  }

  private async embedOpenAiCompatible(input: string[], config: EffectiveEmbeddingConfig): Promise<{ vectors: number[][] | null; error: string | null }> {
    const headers = new Headers({ 'content-type': 'application/json' });
    let rawBaseUrl = config.baseUrl ?? '';

    if (config.providerId) {
      const provider = await this.providers?.findById(config.providerId);
      if (!provider || provider.configurationRequired) {
        return {
          vectors: null,
          error: 'O provider selecionado precisa ser configurado em Console › Providers.',
        };
      }
      rawBaseUrl = provider.baseUrl;
      const credential = config.credentialId ? provider.credentials?.find((entry) => entry.id === config.credentialId) : undefined;
      if (config.credentialId && !credential?.apiKey) {
        return {
          vectors: null,
          error: 'A credencial selecionada não existe mais neste provider.',
        };
      }
      const authFields = config.credentialId ? [] : (provider.authFields ?? []);
      const apiKey = credential?.apiKey ?? provider.apiKey;
      if (!authFields.length && apiKey) {
        headers.set('Authorization', `Bearer ${apiKey}`);
      }
      for (const field of authFields) {
        if (field.target === 'header') {
          headers.set(field.name, `${field.prefix ?? ''}${field.value}`);
        }
      }
    }

    let url: URL;
    try {
      const trimmed = rawBaseUrl.replace(/\/+$/, '');
      const endpoint = /\/embeddings$/i.test(trimmed) ? trimmed : `${trimmed}/embeddings`;
      url = new URL(endpoint);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch {
      return {
        vectors: null,
        error: 'URL do provider de embeddings inválida em Console › Providers.',
      };
    }

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: config.model, input }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) {
        return {
          vectors: null,
          error: `Endpoint de embeddings retornou HTTP ${response.status}. Verifique modelo e credenciais em Console › Providers.`,
        };
      }
      const payload = (await response.json()) as {
        data?: Array<{ index?: number; embedding?: number[] }>;
      };
      if (!Array.isArray(payload.data) || payload.data.length !== input.length) {
        return {
          vectors: null,
          error: 'Resposta OpenAI-compatible não contém embeddings válidos.',
        };
      }
      const ordered = [...payload.data].sort((left, right) => (left.index ?? 0) - (right.index ?? 0)).map((item) => item.embedding ?? []);
      const validated = this.validateVectors(ordered, input.length);
      if (!validated)
        return {
          vectors: null,
          error: 'Dimensões de embedding inconsistentes na resposta.',
        };
      return { vectors: validated, error: null };
    } catch (error) {
      return {
        vectors: null,
        error: error instanceof Error ? error.message : 'Falha de rede ao gerar embeddings.',
      };
    }
  }

  private validateVectors(embeddings: number[][] | undefined, expectedCount: number): number[][] | null {
    if (!embeddings || embeddings.length !== expectedCount) return null;
    const dimension = embeddings[0]?.length ?? 0;
    if (
      dimension === 0 ||
      embeddings.some(
        (embedding) =>
          !Array.isArray(embedding) || embedding.length !== dimension || embedding.some((value) => typeof value !== 'number' || !Number.isFinite(value)),
      )
    ) {
      return null;
    }
    return embeddings;
  }
}
