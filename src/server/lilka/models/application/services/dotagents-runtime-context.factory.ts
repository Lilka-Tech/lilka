import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ModelInteractionKind } from '@/server/lilka/models/domain/services/model-kind-classifier';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import {
  createDotAgentsDecisionsClient,
  createDotAgentsModelClient,
  DOTAGENTS_LAYOUT,
  parseDotAgentsBackendEntry,
  parseUserAgentsConfig,
} from '@/server/shared/dotagents';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import {
  defaultBaseUrlForProvider,
  PROJECT_SYSTEM_ONE_SETTINGS_VERSION,
  type ProjectSystemOneSettings,
} from '@/server/shared/hooks/project-system-one-settings.schema';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { UUID } from '@/server/shared/types/uuid';
import type {
  DotAgentsActor,
  DotAgentsContext,
  DotAgentsDecisionsClient,
  DotAgentsEmbeddingsClient,
  DotAgentsHookModelsConfig,
  DotAgentsLogger,
  DotAgentsModelClient,
} from '@/shared/dotagents-sdk';

export interface BuildDotAgentsContextInput<THost extends Record<string, unknown> = Record<string, unknown>> {
  readonly projectId?: string | null;
  readonly agentId?: string | null;
  readonly agentName?: string | null;
  readonly conversationId?: string | null;
  readonly taskId?: string | null;
  readonly runId?: string | null;
  readonly principal?: string | null;
  readonly toolCallId?: string;
  readonly projectRoot?: string | null;
  readonly agentsRoot: string;
  readonly cwd?: string | null;
  readonly signal?: AbortSignal;
  readonly activeModel?: AiModelConfig | null;
  readonly supportModel?: AiModelConfig | null;
  readonly hookModels?: DotAgentsHookModelsConfig | null;
  readonly actor?: Partial<DotAgentsActor> | null;
  readonly host?: THost;
  readonly allowUnavailableModel?: boolean;
}

/**
 * Builds the canonical, agnostic `DotAgentsContext` shared identically by tools
 * and hooks, whether executed by a primary agent, a nested subagent, or a
 * Workshop test invocation.
 */
@Injectable()
export class DotAgentsRuntimeContextFactory {
  constructor(
    @InjectPinoLogger(DotAgentsRuntimeContextFactory.name) private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly secrets?: LocalSecretVaultService,
  ) {}

  async build<THost extends Record<string, unknown> = Record<string, unknown>>(input: BuildDotAgentsContextInput<THost>): Promise<DotAgentsContext<THost>> {
    const globalAgentsRoot = resolveDotAgentsUserRoot();
    const actor = await this.resolveActor(input);
    const primaryModelConfig = await this.resolvePrimaryModelConfig(input);
    if (!primaryModelConfig && !input.allowUnavailableModel) {
      throw new Error('DOTAGENTS_MODEL_UNAVAILABLE: No active or fallback language model is configured for this execution.');
    }

    const model = primaryModelConfig ? this.toModelClient(primaryModelConfig, input.signal) : createUnavailableModelClient();
    const supportModelConfig = await this.resolveSupportModelConfig(input);
    const supportModel = supportModelConfig ? this.toModelClient(supportModelConfig, input.signal) : undefined;
    const decisions = await this.resolveDecisionsClient(input.projectId ?? null, input.hookModels?.decisions ?? null, input.signal);
    const embeddings = await this.resolveEmbeddingsClient(input.hookModels?.embeddings ?? null, input.signal);

    return {
      model,
      ...(supportModel ? { supportModel } : {}),
      ...(decisions ? { decisions } : {}),
      ...(embeddings ? { embeddings } : {}),
      actor,
      workspace: {
        projectId: input.projectId ?? null,
        projectRoot: input.projectRoot ?? null,
        agentsRoot: input.agentsRoot,
        globalAgentsRoot,
        cwd: input.cwd ?? input.projectRoot ?? null,
      },
      session: {
        runId: input.runId ?? null,
        conversationId: input.conversationId ?? null,
        taskId: input.taskId ?? null,
        principal: input.principal ?? null,
        ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
      },
      ...(input.signal ? { signal: input.signal } : {}),
      log: this.createLogger(actor),
      host: (input.host ?? ({} as THost)) as THost,
    };
  }

  private toModelClient(config: AiModelConfig, defaultSignal?: AbortSignal): DotAgentsModelClient {
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    return createDotAgentsModelClient({
      id,
      provider,
      getLanguageModel: () => this.aiPort.getModelInstanceAsync(config),
      defaultSignal,
    });
  }

  private async resolveActor(input: BuildDotAgentsContextInput<Record<string, unknown>>): Promise<DotAgentsActor> {
    if (input.actor?.id && input.actor?.name && input.actor?.kind) {
      return {
        kind: input.actor.kind,
        id: input.actor.id,
        name: input.actor.name,
        depth: input.actor.depth ?? (input.actor.kind === 'subagent' ? 1 : 0),
        ...(input.actor.parentRunId ? { parentRunId: input.actor.parentRunId } : {}),
        ...(input.actor.role ? { role: input.actor.role } : {}),
      };
    }
    let resolvedName = input.agentName ?? undefined;
    if (!resolvedName && input.agentId && this.dataSource) {
      const agent = await this.dataSource.getRepository(AgentEntity).findOne({
        where: { id: input.agentId as UUID },
        select: { id: true, name: true },
      });
      resolvedName = agent?.name;
    }
    const isSubagent = input.actor?.kind === 'subagent' || Boolean(input.actor?.parentRunId) || (input.actor?.depth ?? 0) > 0;
    return {
      kind: isSubagent ? 'subagent' : 'agent',
      id: input.actor?.id ?? input.agentId ?? 'anonymous',
      name: input.actor?.name ?? resolvedName ?? 'agent',
      depth: input.actor?.depth ?? (isSubagent ? 1 : 0),
      ...(input.actor?.parentRunId ? { parentRunId: input.actor.parentRunId } : {}),
      ...(input.actor?.role ? { role: input.actor.role } : {}),
    };
  }

  private async resolvePrimaryModelConfig(input: BuildDotAgentsContextInput<Record<string, unknown>>): Promise<AiModelConfig | null> {
    const hookModelOverride = input.hookModels?.model?.trim();
    if (hookModelOverride && hookModelOverride !== 'inherit' && hookModelOverride !== 'default') {
      const overridden = await this.findModelEntityByReference(hookModelOverride, 'generative');
      if (overridden?.provider) return toAiModelConfig(overridden);
    }
    if (input.activeModel) return input.activeModel;
    if (!this.dataSource) return null;

    if (input.agentId) {
      const agent = await this.dataSource.getRepository(AgentEntity).findOne({
        where: { id: input.agentId as UUID },
        relations: { model: { provider: true } },
      });
      if (agent?.model?.provider && agent.model.interactionKind === 'generative') {
        return toAiModelConfig(agent.model);
      }
      const firstModelEntry = agent?.executionSequence?.find((entry) => entry.type === 'model');
      if (firstModelEntry && 'id' in firstModelEntry) {
        const model = await this.findModelEntityById(firstModelEntry.id, 'generative');
        if (model?.provider) return toAiModelConfig(model);
      }
    }

    const fromTier = await this.resolveTierModel('default', resolveDotAgentsUserRoot());
    if (fromTier) return fromTier;

    const fallback = await this.dataSource.getRepository(ModelEntity).findOne({
      where: { interactionKind: 'generative' },
      relations: { provider: true },
    });
    return fallback?.provider ? toAiModelConfig(fallback) : null;
  }

  /**
   * Resolves `ctx.supportModel` strictly as a generative text model (`interactionKind === 'generative'`).
   * Decision (`choice` / Jev), `embedding`, and `transcription` models are NEVER allowed here.
   * No hidden Console global default is injected — the hook or agent must explicitly choose one.
   */
  private async resolveSupportModelConfig(input: BuildDotAgentsContextInput<Record<string, unknown>>): Promise<AiModelConfig | null> {
    const hookSupport = input.hookModels?.support?.trim();
    if (hookSupport === 'disabled') return null;
    if (hookSupport && hookSupport !== 'default' && hookSupport !== 'inherit') {
      const overridden = await this.findModelEntityByReference(hookSupport, 'generative');
      if (overridden?.provider) return toAiModelConfig(overridden);
      this.logger.warn(
        { hookSupport },
        'Ignored hook supportModel reference because it does not resolve to a generative model (choice/Jev, embedding and transcription models are disallowed for supportModel).',
      );
      return null;
    }
    if (input.supportModel) {
      if (this.dataSource && input.supportModel.id) {
        const persisted = await this.findModelEntityById(input.supportModel.id);
        if (persisted && persisted.interactionKind !== 'generative') {
          this.logger.warn(
            {
              modelId: persisted.id,
              modelName: persisted.name,
              interactionKind: persisted.interactionKind,
            },
            'Blocked non-generative model from being exposed as ctx.supportModel.',
          );
          return null;
        }
      }
      return input.supportModel;
    }
    return null;
  }

  private async findModelEntityById(modelId: string, requiredKind?: ModelInteractionKind): Promise<ModelEntity | null> {
    if (!this.dataSource) return null;
    const model = await this.dataSource
      .getRepository(ModelEntity)
      .findOne({
        where: { id: modelId as UUID },
        relations: { provider: true },
      })
      .catch(() => null);
    if (!model?.provider) return null;
    if (requiredKind && model.interactionKind !== requiredKind) return null;
    return model;
  }

  private async findModelEntityByReference(reference: string, requiredKind?: ModelInteractionKind): Promise<ModelEntity | null> {
    if (!this.dataSource) return null;
    const trimmed = reference.trim();
    if (!trimmed) return null;

    const byId = await this.findModelEntityById(trimmed, requiredKind);
    if (byId) return byId;

    const parsed = parseDotAgentsBackendEntry(trimmed);
    const modelName = parsed.kind === 'model' ? parsed.model : trimmed;
    const providerHint = parsed.kind === 'model' ? parsed.provider : 'default';
    const models = await this.dataSource.getRepository(ModelEntity).find({
      where: requiredKind ? { name: modelName, interactionKind: requiredKind } : { name: modelName },
      relations: { provider: true },
    });
    return (
      models.find((item) => item.provider && (providerHint === 'default' || item.provider.name.toLowerCase() === providerHint.toLowerCase())) ??
      models.find((item) => Boolean(item.provider)) ??
      null
    );
  }

  private async resolveTierModel(tier: 'default', globalAgentsRoot: string): Promise<AiModelConfig | null> {
    if (!this.dataSource) return null;
    const raw = await readFile(join(globalAgentsRoot, DOTAGENTS_LAYOUT.configFile), 'utf8').catch(() => null);
    if (!raw) return null;
    const config = parseUserAgentsConfig(raw);
    const ref = config.tiers?.[tier];
    if (!ref) return null;
    const parsed = parseDotAgentsBackendEntry(ref);
    if (parsed.kind !== 'model') return null;
    const matched = await this.findModelEntityByReference(ref, 'generative');
    return matched?.provider ? toAiModelConfig(matched) : null;
  }

  private async resolveDecisionsClient(
    projectId: string | null,
    hookDecisionsOverride: string | null,
    signal?: AbortSignal,
  ): Promise<DotAgentsDecisionsClient | undefined> {
    const trimmedOverride = hookDecisionsOverride?.trim() ?? '';
    if (trimmedOverride === 'disabled') return undefined;
    if (!this.dataSource) return undefined;

    if (trimmedOverride && trimmedOverride !== 'default' && trimmedOverride !== 'inherit') {
      const model = await this.findModelEntityByReference(trimmedOverride, 'choice');
      if (model?.provider) {
        const provider = model.provider;
        const providerKind: ProjectSystemOneSettings['provider'] = provider.name === ProviderName.TYPESAFE ? 'typesafe-systemone' : 'openai-compat';
        const apiKey = extractProviderApiKey(provider);
        const baseUrl = (provider.baseUrl?.trim() || defaultBaseUrlForProvider(providerKind)).replace(/\/+$/, '');
        return createDotAgentsDecisionsClient({
          settings: {
            version: PROJECT_SYSTEM_ONE_SETTINGS_VERSION,
            enabled: true,
            provider: providerKind,
            baseUrl,
            model: model.name,
            secretName: 'CONSOLE_CATALOG_PROVIDER',
            timeoutMs: 15_000,
            onProviderError: 'failOpen',
          },
          apiKey: apiKey || 'local',
          defaultSignal: signal,
        });
      }
      this.logger.warn({ hookDecisionsOverride: trimmedOverride }, 'Hook decisions model reference did not match any configured choice model.');
    }

    if (projectId && this.secrets) {
      const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as UUID });
      const settings = project?.systemOneSettings;
      if (settings?.enabled) {
        const principalId = await this.secrets.resolvePrincipalId();
        const apiKey = await this.secrets.resolveUserProjectByName(principalId, projectId, settings.secretName);
        if (apiKey?.trim()) {
          return createDotAgentsDecisionsClient({
            settings,
            apiKey: apiKey.trim(),
            defaultSignal: signal,
          });
        }
      }
    }

    return undefined;
  }

  private async resolveEmbeddingsClient(hookEmbeddingsOverride: string | null, defaultSignal?: AbortSignal): Promise<DotAgentsEmbeddingsClient | undefined> {
    const trimmedOverride = hookEmbeddingsOverride?.trim() ?? '';
    if (!trimmedOverride || trimmedOverride === 'disabled' || trimmedOverride === 'default' || trimmedOverride === 'inherit') {
      return undefined;
    }

    const modelEntity = await this.findModelEntityByReference(trimmedOverride, 'embedding');
    if (!modelEntity?.provider) {
      this.logger.warn({ hookEmbeddingsOverride: trimmedOverride }, 'Hook embeddings model reference did not match any configured embedding model.');
      return undefined;
    }

    const provider = modelEntity.provider;
    const isOllama = provider.name === ProviderName.OLLAMA;
    const backend: 'ollama' | 'openai-compatible' = isOllama ? 'ollama' : 'openai-compatible';
    const model = modelEntity.name;
    const rawBaseUrl = (provider.baseUrl?.trim() || (isOllama ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1')).replace(/\/+$/, '');
    const apiKey = extractProviderApiKey(provider);

    return {
      backend,
      model,
      async embed(input, options) {
        const texts = typeof input === 'string' ? [input] : [...input];
        if (texts.length === 0) return { vectors: [], model, dimension: 0 };
        const signal = options?.signal ?? defaultSignal;
        if (backend === 'ollama') {
          const ollamaRoot = rawBaseUrl.replace(/\/v1$/i, '');
          const response = await fetch(`${ollamaRoot}/api/embed`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, input: texts }),
            signal,
          });
          if (!response.ok) throw new Error(`OLLAMA_EMBED_FAILED:${response.status}`);
          const payload = (await response.json()) as {
            embeddings?: number[][];
          };
          const vectors = Array.isArray(payload.embeddings) ? payload.embeddings : [];
          return { vectors, model, dimension: vectors[0]?.length ?? 0 };
        }
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        for (const field of provider.authFields ?? []) {
          if (field.target === 'header' && field.value?.trim()) {
            headers[field.name] = `${field.prefix ?? ''}${field.value}`;
          }
        }
        const endpoint = /\/embeddings$/i.test(rawBaseUrl) ? rawBaseUrl : `${rawBaseUrl}/embeddings`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({ model, input: texts }),
          signal,
        });
        if (!response.ok) throw new Error(`OPENAI_EMBED_FAILED:${response.status}`);
        const payload = (await response.json()) as {
          data?: Array<{ embedding?: number[] }>;
        };
        const vectors = (payload.data ?? []).map((item) => (Array.isArray(item.embedding) ? item.embedding : [])).filter((vec) => vec.length > 0);
        return { vectors, model, dimension: vectors[0]?.length ?? 0 };
      },
    };
  }

  private createLogger(actor: DotAgentsActor): DotAgentsLogger {
    const prefix = `[dotagents:${actor.kind}:${actor.name}]`;
    return {
      debug: (message, meta) => this.logger.debug(meta ?? {}, `${prefix} ${message}`),
      info: (message, meta) => this.logger.info(meta ?? {}, `${prefix} ${message}`),
      warn: (message, meta) => this.logger.warn(meta ?? {}, `${prefix} ${message}`),
      error: (message, meta) => this.logger.error(meta ?? {}, `${prefix} ${message}`),
    };
  }
}

function extractProviderApiKey(provider: ModelEntity['provider']): string {
  return (
    provider.apiKey?.trim() ||
    provider.credentials?.find((entry) => entry.apiKey?.trim())?.apiKey?.trim() ||
    provider.authFields?.find((field) => field.value?.trim())?.value?.trim() ||
    ''
  );
}

function toAiModelConfig(model: ModelEntity): AiModelConfig {
  return {
    id: model.id,
    name: model.name,
    provider: {
      name: model.provider.name,
      apiKey: model.provider.apiKey ?? '',
      baseUrl: model.provider.baseUrl ?? '',
      authFields: model.provider.authFields ?? [],
      configurationRequired: model.provider.configurationRequired,
    },
  };
}

function createUnavailableModelClient(): DotAgentsModelClient {
  const unavailable = (): never => {
    throw new Error('DOTAGENTS_MODEL_UNAVAILABLE: No active or fallback language model is configured for this execution.');
  };
  return {
    id: 'unconfigured',
    provider: 'none',
    generateText: async () => unavailable(),
    generateObject: async () => unavailable(),
  };
}
