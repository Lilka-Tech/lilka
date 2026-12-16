import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import {
  createDotAgentsAudioClient,
  createDotAgentsDecisionsClient,
  createDotAgentsImageClient,
  createDotAgentsModelClient,
  createDotAgentsTranscriptionClient,
  createDotAgentsVideoClient,
  DOTAGENTS_LAYOUT,
  type DotAgentsMediaIoPolicy,
  parseDotAgentsBackendEntry,
  parseUserAgentsConfig,
} from '@/server/shared/dotagents';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import {
  DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS,
  defaultBaseUrlForProvider,
  PROJECT_SYSTEM_ONE_SETTINGS_VERSION,
  type ProjectSystemOneSettings,
} from '@/server/shared/hooks/project-system-one-settings.schema';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { UUID } from '@/server/shared/types/uuid';
import type {
  DotAgentsActor,
  DotAgentsAudioClient,
  DotAgentsContext,
  DotAgentsDecisionsClient,
  DotAgentsEmbeddingsClient,
  DotAgentsHookModelsConfig,
  DotAgentsImageClient,
  DotAgentsLogger,
  DotAgentsModelClient,
  DotAgentsModelsConfig,
  DotAgentsTranscriptionClient,
  DotAgentsVideoClient,
} from '@/shared/dotagents-sdk';
import type { CapabilityModelBinding, CapabilityModelSlot } from '@/shared/models/capability-defaults.schema';
import { type ModelCapability, modelHasCapability, modelSupportsTextChat } from '@/shared/models/model-capabilities';

export type LocalWhisperRunner = (req: { path: string; model: string; language?: string }) => Promise<{
  sourcePath: string;
  transcript: string;
  language: string | null;
  durationSeconds: number | null;
  segments: Array<{ start: number; end: number; text: string }>;
}>;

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
  /** Unified model overrides for tools, tool packs, hooks, and hook packs. */
  readonly models?: DotAgentsModelsConfig | null;
  /** Backwards-compatible alias for `models`. */
  readonly hookModels?: DotAgentsHookModelsConfig | null;
  readonly runLocalWhisper?: LocalWhisperRunner;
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
    @Optional() private readonly fileValidator?: FileValidationService,
  ) {}

  async build<THost extends Record<string, unknown> = Record<string, unknown>>(input: BuildDotAgentsContextInput<THost>): Promise<DotAgentsContext<THost>> {
    const globalAgentsRoot = resolveDotAgentsUserRoot();
    const effectiveModels: DotAgentsModelsConfig | null = input.models ?? input.hookModels ?? null;
    const actor = await this.resolveActor(input);
    const userSettings = await this.loadUserSettings();
    const mediaPolicy = this.buildMediaIoPolicy(input.projectRoot ?? null, globalAgentsRoot);

    const primaryResolved = await this.resolvePrimaryModel(input, effectiveModels);
    if (!primaryResolved.config && !input.allowUnavailableModel) {
      throw new Error('DOTAGENTS_MODEL_UNAVAILABLE: No active or fallback language model is configured for this execution.');
    }

    const model = primaryResolved.config ? this.toModelClient(primaryResolved.config, input.signal, mediaPolicy) : createUnavailableModelClient();
    const supportModelConfig = await this.resolveSupportModelConfig(input, effectiveModels);
    const supportModel = supportModelConfig ? this.toModelClient(supportModelConfig, input.signal, mediaPolicy) : undefined;

    const decisions = await this.resolveDecisionsClient(input.projectId ?? null, effectiveModels?.decisions ?? null, userSettings, input.signal);
    const embeddings = await this.resolveEmbeddingsClient(effectiveModels?.embeddings ?? null, userSettings, input.signal);
    const transcription = await this.resolveTranscriptionClient(
      effectiveModels?.transcription ?? null,
      userSettings,
      mediaPolicy,
      input.runLocalWhisper,
      input.signal,
    );
    const image = await this.resolveImageClient(effectiveModels?.image ?? null, userSettings, mediaPolicy, input.signal);
    const audio = await this.resolveAudioClient(effectiveModels?.audio ?? null, userSettings, mediaPolicy, input.signal);
    const video = await this.resolveVideoClient(effectiveModels?.video ?? null, userSettings, mediaPolicy, input.signal);

    const vision = await this.resolveMultimodalInputClient(
      effectiveModels?.vision ?? null,
      'imageInput',
      'image_input',
      primaryResolved.entity,
      primaryResolved.config,
      userSettings,
      mediaPolicy,
      input.signal,
    );
    const audioInput = await this.resolveMultimodalInputClient(
      effectiveModels?.audioInput ?? null,
      'audioInput',
      'audio_input',
      primaryResolved.entity,
      primaryResolved.config,
      userSettings,
      mediaPolicy,
      input.signal,
    );
    const videoInput = await this.resolveMultimodalInputClient(
      effectiveModels?.videoInput ?? null,
      'videoInput',
      'video_input',
      primaryResolved.entity,
      primaryResolved.config,
      userSettings,
      mediaPolicy,
      input.signal,
    );

    return {
      model,
      ...(supportModel ? { supportModel } : {}),
      ...(decisions ? { decisions } : {}),
      ...(embeddings ? { embeddings } : {}),
      ...(transcription ? { transcription } : {}),
      ...(image ? { image } : {}),
      ...(vision ? { vision } : {}),
      ...(audio ? { audio } : {}),
      ...(audioInput ? { audioInput } : {}),
      ...(video ? { video } : {}),
      ...(videoInput ? { videoInput } : {}),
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

  private buildMediaIoPolicy(projectRoot: string | null, globalAgentsRoot: string): DotAgentsMediaIoPolicy {
    const validator = this.fileValidator;
    const boundaryRoot = projectRoot ?? undefined;
    return {
      outputRoot: projectRoot || globalAgentsRoot,
      projectRoot,
      ...(validator
        ? {
            validateReadPath: (targetPath: string) => validator.validatePath(targetPath, boundaryRoot),
            validateWritePath: (targetPath: string) => validator.validateWritablePath(targetPath, boundaryRoot),
          }
        : {}),
    };
  }

  private loadUserSettings(): Promise<UserSettingsEntity | null> {
    if (!this.dataSource) return Promise.resolve(null);
    return this.dataSource
      .getRepository(UserSettingsEntity)
      .findOne({ where: {} })
      .catch(() => null);
  }

  private readDefaultSlotBinding(settings: UserSettingsEntity | null, slot: CapabilityModelSlot): CapabilityModelBinding | null {
    if (!settings) return null;
    const direct = settings.defaultCapabilityModels?.[slot];
    if (direct?.modelId) return direct;
    if (slot === 'transcription' && settings.transcriptionModelId) {
      return { modelId: settings.transcriptionModelId, credentialId: settings.transcriptionCredentialId ?? null };
    }
    if (slot === 'embeddings' && settings.embeddingModelId) {
      return { modelId: settings.embeddingModelId, credentialId: settings.embeddingCredentialId ?? null };
    }
    return null;
  }

  private toModelClient(config: AiModelConfig, defaultSignal?: AbortSignal, mediaPolicy?: DotAgentsMediaIoPolicy): DotAgentsModelClient {
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    return createDotAgentsModelClient({
      id,
      provider,
      getLanguageModel: () => this.aiPort.getModelInstanceAsync(config),
      defaultSignal,
      mediaPolicy,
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

  private async resolvePrimaryModel(
    input: BuildDotAgentsContextInput<Record<string, unknown>>,
    modelsConfig: DotAgentsModelsConfig | null,
  ): Promise<{ config: AiModelConfig | null; entity: ModelEntity | null }> {
    const override = modelsConfig?.model?.trim();
    if (override && override !== 'inherit' && override !== 'default') {
      const overridden = await this.findModelEntityByReference(override, 'text_generation');
      if (overridden?.provider) return { config: toAiModelConfig(overridden), entity: overridden };
    }
    if (input.activeModel) {
      const entity = input.activeModel.id ? await this.findModelEntityById(input.activeModel.id) : null;
      return { config: input.activeModel, entity };
    }
    if (!this.dataSource) return { config: null, entity: null };

    if (input.agentId) {
      const agent = await this.dataSource.getRepository(AgentEntity).findOne({
        where: { id: input.agentId as UUID },
        relations: { model: { provider: true } },
      });
      if (agent?.model?.provider && modelSupportsTextChat(agent.model)) {
        return { config: toAiModelConfig(agent.model), entity: agent.model };
      }
      const firstModelEntry = agent?.executionSequence?.find((entry) => entry.type === 'model');
      if (firstModelEntry && 'id' in firstModelEntry) {
        const model = await this.findModelEntityById(firstModelEntry.id, 'text_generation');
        if (model?.provider) return { config: toAiModelConfig(model), entity: model };
      }
    }

    const fromTier = await this.resolveTierModel('default', resolveDotAgentsUserRoot());
    if (fromTier) return fromTier;

    const allGenerative = await this.dataSource.getRepository(ModelEntity).find({
      where: { interactionKind: 'generative' },
      relations: { provider: true },
    });
    const fallback = allGenerative.find((candidate) => candidate.provider && modelSupportsTextChat(candidate)) ?? null;
    return fallback?.provider ? { config: toAiModelConfig(fallback), entity: fallback } : { config: null, entity: null };
  }

  /**
   * Resolves `ctx.supportModel` strictly as a text-generating model.
   * Decision (`choice` / Jev), `embedding`, `transcription`, and dedicated `media`
   * models are NEVER allowed here.
   */
  private async resolveSupportModelConfig(
    input: BuildDotAgentsContextInput<Record<string, unknown>>,
    modelsConfig: DotAgentsModelsConfig | null,
  ): Promise<AiModelConfig | null> {
    const supportOverride = modelsConfig?.support?.trim();
    if (supportOverride === 'disabled') return null;
    if (supportOverride && supportOverride !== 'default' && supportOverride !== 'inherit') {
      const overridden = await this.findModelEntityByReference(supportOverride, 'text_generation');
      if (overridden?.provider) return toAiModelConfig(overridden);
      this.logger.warn({ supportOverride }, 'Ignored supportModel reference because it does not resolve to a text-generation model.');
      return null;
    }
    if (input.supportModel) {
      if (this.dataSource && input.supportModel.id) {
        const persisted = await this.findModelEntityById(input.supportModel.id);
        if (persisted && !modelSupportsTextChat(persisted)) {
          this.logger.warn(
            {
              modelId: persisted.id,
              modelName: persisted.name,
              interactionKind: persisted.interactionKind,
            },
            'Blocked non-text-generative model from being exposed as ctx.supportModel.',
          );
          return null;
        }
      }
      return input.supportModel;
    }
    return null;
  }

  private async findModelEntityById(modelId: string, requiredCapability?: ModelCapability): Promise<ModelEntity | null> {
    if (!this.dataSource) return null;
    const model = await this.dataSource
      .getRepository(ModelEntity)
      .findOne({
        where: { id: modelId as UUID },
        relations: { provider: true },
      })
      .catch(() => null);
    if (!model?.provider) return null;
    if (requiredCapability && !modelHasCapability(model, requiredCapability)) return null;
    return model;
  }

  private async findModelEntityByReference(reference: string, requiredCapability?: ModelCapability): Promise<ModelEntity | null> {
    if (!this.dataSource) return null;
    const trimmed = reference.trim();
    if (!trimmed) return null;

    const byId = await this.findModelEntityById(trimmed, requiredCapability);
    if (byId) return byId;

    const parsed = parseDotAgentsBackendEntry(trimmed);
    const modelName = parsed.kind === 'model' ? parsed.model : trimmed;
    const providerHint = parsed.kind === 'model' ? parsed.provider : 'default';
    const models = await this.dataSource.getRepository(ModelEntity).find({
      where: { name: modelName },
      relations: { provider: true },
    });
    const eligible = requiredCapability ? models.filter((item) => modelHasCapability(item, requiredCapability)) : models;
    return (
      eligible.find((item) => item.provider && (providerHint === 'default' || item.provider.name.toLowerCase() === providerHint.toLowerCase())) ??
      eligible.find((item) => Boolean(item.provider)) ??
      null
    );
  }

  private async resolveCapabilityModel(
    overrideRef: string | null | undefined,
    slot: CapabilityModelSlot,
    requiredCapability: ModelCapability,
    settings: UserSettingsEntity | null,
  ): Promise<{ model: ModelEntity; credentialId?: string | null } | null> {
    const trimmed = overrideRef?.trim() ?? '';
    if (trimmed === 'disabled') return null;

    if (trimmed && trimmed !== 'default' && trimmed !== 'inherit') {
      const overridden = await this.findModelEntityByReference(trimmed, requiredCapability);
      if (overridden?.provider) return { model: overridden };
      this.logger.warn({ slot, reference: trimmed, requiredCapability }, 'Model override did not match any catalog model with the required capability.');
      return null;
    }

    const defaultBinding = this.readDefaultSlotBinding(settings, slot);
    if (defaultBinding?.modelId) {
      const fromDefault = await this.findModelEntityById(defaultBinding.modelId, requiredCapability);
      if (fromDefault?.provider) {
        return { model: fromDefault, credentialId: defaultBinding.credentialId ?? null };
      }
    }

    return null;
  }

  private async resolveTierModel(tier: 'default', globalAgentsRoot: string): Promise<{ config: AiModelConfig; entity: ModelEntity } | null> {
    if (!this.dataSource) return null;
    const raw = await readFile(join(globalAgentsRoot, DOTAGENTS_LAYOUT.configFile), 'utf8').catch(() => null);
    if (!raw) return null;
    const config = parseUserAgentsConfig(raw);
    const ref = config.tiers?.[tier];
    if (!ref) return null;
    const parsed = parseDotAgentsBackendEntry(ref);
    if (parsed.kind !== 'model') return null;
    const matched = await this.findModelEntityByReference(ref, 'text_generation');
    return matched?.provider ? { config: toAiModelConfig(matched), entity: matched } : null;
  }

  private async resolveDecisionsClient(
    projectId: string | null,
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
    signal?: AbortSignal,
  ): Promise<DotAgentsDecisionsClient | undefined> {
    const trimmedOverride = overrideRef?.trim() ?? '';
    if (trimmedOverride === 'disabled') return undefined;
    if (!this.dataSource) return undefined;

    if (trimmedOverride && trimmedOverride !== 'default' && trimmedOverride !== 'inherit') {
      const model = await this.findModelEntityByReference(trimmedOverride, 'decisions');
      if (model?.provider) {
        return this.buildDecisionsClientFromModel(model, undefined, signal);
      }
      this.logger.warn({ decisionsOverride: trimmedOverride }, 'Decisions model reference did not match any configured decisions model.');
    }

    if (projectId && this.secrets) {
      const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as UUID });
      const projectSettings = project?.systemOneSettings;
      if (projectSettings?.enabled) {
        const principalId = await this.secrets.resolvePrincipalId();
        const apiKey = await this.secrets.resolveUserProjectByName(principalId, projectId, projectSettings.secretName);
        if (apiKey?.trim()) {
          return createDotAgentsDecisionsClient({
            settings: projectSettings,
            apiKey: apiKey.trim(),
            defaultSignal: signal,
          });
        }
      }
    }

    const fromDefault = await this.resolveCapabilityModel(null, 'decisions', 'decisions', settings);
    if (fromDefault) {
      return this.buildDecisionsClientFromModel(fromDefault.model, fromDefault.credentialId, signal);
    }

    return undefined;
  }

  private buildDecisionsClientFromModel(model: ModelEntity, credentialId?: string | null, signal?: AbortSignal): DotAgentsDecisionsClient {
    const provider = model.provider;
    const providerKind: ProjectSystemOneSettings['provider'] = provider.name === ProviderName.TYPESAFE ? 'typesafe-systemone' : 'openai-compat';
    const apiKey = extractProviderApiKey(provider, credentialId);
    const baseUrl = (provider.baseUrl?.trim() || defaultBaseUrlForProvider(providerKind)).replace(/\/+$/, '');
    return createDotAgentsDecisionsClient({
      settings: {
        version: PROJECT_SYSTEM_ONE_SETTINGS_VERSION,
        enabled: true,
        provider: providerKind,
        baseUrl,
        model: model.name,
        secretName: DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS.secretName,
        timeoutMs: 15_000,
        onProviderError: 'failOpen',
      },
      apiKey: apiKey || 'local',
      defaultSignal: signal,
    });
  }

  private async resolveEmbeddingsClient(
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
    defaultSignal?: AbortSignal,
  ): Promise<DotAgentsEmbeddingsClient | undefined> {
    const resolved = await this.resolveCapabilityModel(overrideRef, 'embeddings', 'embeddings', settings);
    if (!resolved) return undefined;

    const { model: modelEntity, credentialId } = resolved;
    const provider = modelEntity.provider;
    const isOllama = provider.name === ProviderName.OLLAMA;
    const backend: 'ollama' | 'openai-compatible' = isOllama ? 'ollama' : 'openai-compatible';
    const model = modelEntity.name;
    const rawBaseUrl = (provider.baseUrl?.trim() || (isOllama ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1')).replace(/\/+$/, '');
    const apiKey = extractProviderApiKey(provider, credentialId);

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
          const payload = (await response.json()) as { embeddings?: number[][] };
          const vectors = Array.isArray(payload.embeddings) ? payload.embeddings : [];
          return { vectors, model, dimension: vectors[0]?.length ?? 0 };
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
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
        const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
        const vectors = (payload.data ?? []).map((item) => (Array.isArray(item.embedding) ? item.embedding : [])).filter((vec) => vec.length > 0);
        return { vectors, model, dimension: vectors[0]?.length ?? 0 };
      },
    };
  }

  private async resolveImageClient(
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
    mediaPolicy: DotAgentsMediaIoPolicy,
    defaultSignal?: AbortSignal,
  ): Promise<DotAgentsImageClient | undefined> {
    const resolved = await this.resolveCapabilityModel(overrideRef, 'imageGeneration', 'image_generation', settings);
    if (!resolved) return undefined;
    const config = toAiModelConfig(resolved.model, resolved.credentialId);
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    return createDotAgentsImageClient({
      id,
      modelName: config.name,
      provider,
      getImageModel: () => this.aiPort.getImageModelInstanceAsync(config),
      getLanguageModel: () => this.aiPort.getModelInstanceAsync(config),
      mediaPolicy,
      defaultSignal,
    });
  }

  private async resolveAudioClient(
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
    mediaPolicy: DotAgentsMediaIoPolicy,
    defaultSignal?: AbortSignal,
  ): Promise<DotAgentsAudioClient | undefined> {
    const resolved = await this.resolveCapabilityModel(overrideRef, 'audioGeneration', 'audio_generation', settings);
    if (!resolved) return undefined;
    const config = toAiModelConfig(resolved.model, resolved.credentialId);
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    return createDotAgentsAudioClient({
      id,
      modelName: config.name,
      provider,
      baseUrl: config.provider.baseUrl,
      apiKey: config.provider.apiKey,
      authFields: config.provider.authFields,
      getSpeechModel: () => this.aiPort.getSpeechModelInstanceAsync(config),
      mediaPolicy,
      defaultSignal,
    });
  }

  private async resolveVideoClient(
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
    mediaPolicy: DotAgentsMediaIoPolicy,
    defaultSignal?: AbortSignal,
  ): Promise<DotAgentsVideoClient | undefined> {
    const resolved = await this.resolveCapabilityModel(overrideRef, 'videoGeneration', 'video_generation', settings);
    if (!resolved) return undefined;
    const config = toAiModelConfig(resolved.model, resolved.credentialId);
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    return createDotAgentsVideoClient({
      id,
      modelName: config.name,
      provider,
      getVideoModel: () => this.aiPort.getVideoModelInstanceAsync(config),
      mediaPolicy,
      defaultSignal,
    });
  }

  private async resolveTranscriptionClient(
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
    mediaPolicy: DotAgentsMediaIoPolicy,
    runLocalWhisper?: LocalWhisperRunner,
    defaultSignal?: AbortSignal,
  ): Promise<DotAgentsTranscriptionClient | undefined> {
    const trimmed = overrideRef?.trim() ?? '';
    if (trimmed === 'disabled') return undefined;

    let resolved = await this.resolveCapabilityModel(overrideRef, 'transcription', 'transcription', settings);
    if (!resolved && trimmed && trimmed !== 'default' && trimmed !== 'inherit') {
      // Allow an explicit override pointing to a multimodal audio-input model as well.
      const audioFallback = await this.findModelEntityByReference(trimmed, 'audio_input');
      if (audioFallback?.provider) resolved = { model: audioFallback };
    }
    if (!resolved) return undefined;

    const config = toAiModelConfig(resolved.model, resolved.credentialId);
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    const isWhisperLocal = provider === ProviderName.WHISPER_LOCAL;
    const isAudioLlm = !modelHasCapability(resolved.model, 'transcription') && modelHasCapability(resolved.model, 'audio_input');

    return createDotAgentsTranscriptionClient({
      id,
      modelName: config.name,
      provider,
      baseUrl: config.provider.baseUrl,
      apiKey: config.provider.apiKey,
      authFields: config.provider.authFields,
      ...(isWhisperLocal && runLocalWhisper ? { runLocalWhisper } : {}),
      ...(!isWhisperLocal && !isAudioLlm ? { getTranscriptionModel: () => this.aiPort.getTranscriptionModelInstanceAsync(config) } : {}),
      ...(isAudioLlm ? { getAudioInputLanguageModel: () => this.aiPort.getModelInstanceAsync(config) } : {}),
      mediaPolicy,
      defaultSignal,
    });
  }

  private async resolveMultimodalInputClient(
    overrideRef: string | null,
    slot: CapabilityModelSlot,
    requiredCapability: ModelCapability,
    activeEntity: ModelEntity | null,
    activeConfig: AiModelConfig | null,
    settings: UserSettingsEntity | null,
    mediaPolicy: DotAgentsMediaIoPolicy,
    defaultSignal?: AbortSignal,
  ): Promise<DotAgentsModelClient | undefined> {
    const trimmed = overrideRef?.trim() ?? '';
    if (trimmed === 'disabled') return undefined;

    const resolved = await this.resolveCapabilityModel(overrideRef, slot, requiredCapability, settings);
    if (resolved) {
      return this.toModelClient(toAiModelConfig(resolved.model, resolved.credentialId), defaultSignal, mediaPolicy);
    }

    // Automatic fallback: if the executing agent's own active model supports this input modality, expose it directly.
    if (activeConfig && activeEntity && modelHasCapability(activeEntity, requiredCapability)) {
      return this.toModelClient(activeConfig, defaultSignal, mediaPolicy);
    }

    return undefined;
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

function extractProviderApiKey(provider: ModelEntity['provider'], credentialId?: string | null): string {
  if (credentialId?.trim()) {
    const matched = provider.credentials?.find((entry) => entry.id === credentialId.trim() && entry.apiKey?.trim());
    if (matched?.apiKey?.trim()) return matched.apiKey.trim();
  }
  return (
    provider.apiKey?.trim() ||
    provider.credentials?.find((entry) => entry.apiKey?.trim())?.apiKey?.trim() ||
    provider.authFields?.find((field) => field.value?.trim())?.value?.trim() ||
    ''
  );
}

function toAiModelConfig(model: ModelEntity, credentialId?: string | null): AiModelConfig {
  const apiKey = extractProviderApiKey(model.provider, credentialId);
  return {
    id: model.id,
    name: model.name,
    provider: {
      name: model.provider.name,
      apiKey,
      baseUrl: model.provider.baseUrl ?? '',
      authFields: credentialId ? [] : (model.provider.authFields ?? []),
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
