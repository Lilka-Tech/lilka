import { readFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { LocalOnnxInferenceContract } from '@/server/shared/contracts/local-onnx-inference.contract';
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
  resolveSystemOneEndpoint,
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
import {
  type AgentCapabilityModelsConfig,
  type CapabilityModelBinding,
  type CapabilityModelSlot,
  resolveCascadedModelSlot,
} from '@/shared/models/capability-defaults.schema';
import { isBatchOnlyModelName, type ModelCapability, modelHasCapability, modelSupportsTextChat } from '@/shared/models/model-capabilities';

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
  readonly agentModels?: AgentCapabilityModelsConfig | null;
  readonly models?: DotAgentsModelsConfig | null;
  readonly hookModels?: DotAgentsHookModelsConfig | null;
  readonly runLocalWhisper?: LocalWhisperRunner;
  readonly actor?: Partial<DotAgentsActor> | null;
  readonly host?: THost;
  readonly allowUnavailableModel?: boolean;
}

const CONTEXT_CACHE_TTL_MS = 5_000;
const MAX_ENTITY_CACHE_ENTRIES = 128;

interface TimedCacheEntry<T> {
  readonly value: T;
  readonly expiresAt: number;
}

type ResolvedDecisionsDescriptor =
  | {
      readonly kind: 'http';
      readonly settings: ProjectSystemOneSettings;
      readonly apiKey: string;
    }
  | {
      readonly kind: 'local-onnx';
      readonly model: string;
    };

interface ResolvedEmbeddingsDescriptor {
  readonly model: ModelEntity;
  readonly credentialId?: string | null;
}

interface ResolvedMediaDescriptor {
  readonly config: AiModelConfig;
  readonly model?: ModelEntity;
}

interface ResolvedContextDescriptors {
  readonly primaryResolved: { config: AiModelConfig | null; entity: ModelEntity | null };
  readonly supportModelConfig: AiModelConfig | null;
  readonly decisions: ResolvedDecisionsDescriptor | null;
  readonly embeddings: ResolvedEmbeddingsDescriptor | null;
  readonly transcription: ResolvedMediaDescriptor | null;
  readonly image: ResolvedMediaDescriptor | null;
  readonly audio: ResolvedMediaDescriptor | null;
  readonly video: ResolvedMediaDescriptor | null;
  readonly vision: AiModelConfig | null;
  readonly audioInput: AiModelConfig | null;
  readonly videoInput: AiModelConfig | null;
  readonly subprojects: Array<{ name: string; path: string; root: string }>;
  readonly userName: string | null;
}

function readTimedCache<T>(cache: Map<string, TimedCacheEntry<T>>, key: string, now: number): { hit: true; value: T } | { hit: false } {
  const entry = cache.get(key);
  if (!entry) return { hit: false };
  if (entry.expiresAt <= now) {
    cache.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value };
}

function writeTimedCache<T>(cache: Map<string, TimedCacheEntry<T>>, key: string, value: T, now: number): void {
  if (cache.has(key)) cache.delete(key);
  if (cache.size >= MAX_ENTITY_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: now + CONTEXT_CACHE_TTL_MS });
}

function extractModelCacheId(model: AiModelConfig | null | undefined): string | null {
  return model?.id ?? model?.name ?? null;
}

function buildContextDescriptorsCacheKey(
  input: BuildDotAgentsContextInput<Record<string, unknown>>,
  cascadedModels: DotAgentsModelsConfig | null,
  globalAgentsRoot: string,
): string {
  return JSON.stringify([
    globalAgentsRoot,
    input.projectId ?? null,
    input.projectRoot ?? null,
    input.agentId ?? null,
    extractModelCacheId(input.activeModel),
    extractModelCacheId(input.supportModel),
    cascadedModels,
  ]);
}

function slotRef(models: DotAgentsModelsConfig | null, key: keyof DotAgentsModelsConfig): string | null {
  return models?.[key] ?? null;
}

function isExplicitOverrideRef(trimmed: string): boolean {
  return Boolean(trimmed) && trimmed !== 'default' && trimmed !== 'inherit';
}

function parseModelReference(trimmed: string): { modelName: string; providerHint: string } {
  const parsed = parseDotAgentsBackendEntry(trimmed);
  return parsed.kind === 'model' ? { modelName: parsed.model, providerHint: parsed.provider } : { modelName: trimmed, providerHint: 'default' };
}

function selectMatchingModelEntity(models: ModelEntity[], providerHint: string, requiredCapability?: ModelCapability): ModelEntity | null {
  const eligible = requiredCapability ? models.filter((item) => modelHasCapability(item, requiredCapability)) : models;
  const loweredHint = providerHint.toLowerCase();
  const preferred = eligible.find((item) => Boolean(item.provider) && (providerHint === 'default' || item.provider.name.toLowerCase() === loweredHint));
  return preferred ?? eligible.find((item) => Boolean(item.provider)) ?? null;
}

function omitUndefinedFields<T extends Record<string, unknown>>(entries: T): Partial<T> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) output[key] = value;
  }
  return output as Partial<T>;
}

/**
 * Builds the canonical, agnostic `DotAgentsContext` shared identically by tools
 * and hooks, whether executed by a primary agent, a nested subagent, or a
 * Workshop test invocation.
 */
@Injectable()
export class DotAgentsRuntimeContextFactory {
  private userSettingsCache: TimedCacheEntry<UserSettingsEntity | null> | null = null;
  private readonly projectCache = new Map<string, TimedCacheEntry<ProjectEntity | null>>();
  private readonly agentCapabilityCache = new Map<string, TimedCacheEntry<AgentCapabilityModelsConfig | null>>();
  private readonly modelByIdCache = new Map<string, TimedCacheEntry<ModelEntity | null>>();
  private readonly modelsByNameCache = new Map<string, TimedCacheEntry<ModelEntity[]>>();
  private readonly descriptorsCache = new Map<string, TimedCacheEntry<ResolvedContextDescriptors>>();

  constructor(
    @InjectPinoLogger(DotAgentsRuntimeContextFactory.name) private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly secrets?: LocalSecretVaultService,
    @Optional() private readonly fileValidator?: FileValidationService,
    @Optional() private readonly localOnnx?: LocalOnnxInferenceContract,
  ) {}

  invalidateCache(): void {
    this.userSettingsCache = null;
    this.projectCache.clear();
    this.agentCapabilityCache.clear();
    this.modelByIdCache.clear();
    this.modelsByNameCache.clear();
    this.descriptorsCache.clear();
  }

  async build<THost extends Record<string, unknown> = Record<string, unknown>>(input: BuildDotAgentsContextInput<THost>): Promise<DotAgentsContext<THost>> {
    const globalAgentsRoot = resolveDotAgentsUserRoot();
    const effectiveModels: DotAgentsModelsConfig | null = input.models ?? input.hookModels ?? null;
    const [agentModels, actor] = await Promise.all([this.resolveAgentCapabilityModels(input), this.resolveActor(input)]);
    const cascadedModels = mergeCascadedModelsConfig(effectiveModels, agentModels);
    const descriptors = await this.resolveOrCacheContextDescriptors(input, cascadedModels, globalAgentsRoot);

    if (!descriptors.primaryResolved.config && !input.allowUnavailableModel) {
      throw new Error('DOTAGENTS_MODEL_UNAVAILABLE: No active or fallback language model is configured for this execution.');
    }

    return this.assembleContextFromDescriptors(input, descriptors, actor, globalAgentsRoot);
  }

  private async resolveOrCacheContextDescriptors(
    input: BuildDotAgentsContextInput<Record<string, unknown>>,
    cascadedModels: DotAgentsModelsConfig | null,
    globalAgentsRoot: string,
  ): Promise<ResolvedContextDescriptors> {
    const cacheKey = buildContextDescriptorsCacheKey(input, cascadedModels, globalAgentsRoot);
    const cached = readTimedCache(this.descriptorsCache, cacheKey, Date.now());
    if (cached.hit) return cached.value;

    const projectId = input.projectId ?? null;
    const [userSettings, project, primaryResolved, supportModelConfig] = await Promise.all([
      this.loadUserSettings(),
      this.loadProjectById(projectId),
      this.resolvePrimaryModel(input, cascadedModels),
      this.resolveSupportModelConfig(input, cascadedModels),
    ]);
    const optionalSlots = await this.resolveOptionalSlotDescriptors(projectId, project, cascadedModels, primaryResolved, userSettings);
    const descriptors: ResolvedContextDescriptors = {
      primaryResolved,
      supportModelConfig,
      ...optionalSlots,
      subprojects: this.extractProjectSubprojects(project, input.projectRoot ?? null),
      userName: this.resolveUserFirstName(userSettings),
    };
    writeTimedCache(this.descriptorsCache, cacheKey, descriptors, Date.now());
    return descriptors;
  }

  private async resolveOptionalSlotDescriptors(
    projectId: string | null,
    project: ProjectEntity | null,
    cascadedModels: DotAgentsModelsConfig | null,
    primaryResolved: { config: AiModelConfig | null; entity: ModelEntity | null },
    userSettings: UserSettingsEntity | null,
  ) {
    const [decisions, embeddings, transcription, image, audio, video, vision, audioInput, videoInput] = await Promise.all([
      this.resolveDecisionsDescriptor(projectId, project, slotRef(cascadedModels, 'decisions'), userSettings),
      this.resolveEmbeddingsDescriptor(slotRef(cascadedModels, 'embeddings'), userSettings),
      this.resolveTranscriptionDescriptor(slotRef(cascadedModels, 'transcription'), userSettings),
      this.resolveMediaSlotDescriptor(slotRef(cascadedModels, 'image'), 'imageGeneration', 'image_generation', userSettings),
      this.resolveMediaSlotDescriptor(slotRef(cascadedModels, 'audio'), 'audioGeneration', 'audio_generation', userSettings),
      this.resolveMediaSlotDescriptor(slotRef(cascadedModels, 'video'), 'videoGeneration', 'video_generation', userSettings),
      this.resolveMultimodalInputConfig(
        slotRef(cascadedModels, 'vision'),
        'imageInput',
        'image_input',
        primaryResolved.entity,
        primaryResolved.config,
        userSettings,
      ),
      this.resolveMultimodalInputConfig(
        slotRef(cascadedModels, 'audioInput'),
        'audioInput',
        'audio_input',
        primaryResolved.entity,
        primaryResolved.config,
        userSettings,
      ),
      this.resolveMultimodalInputConfig(
        slotRef(cascadedModels, 'videoInput'),
        'videoInput',
        'video_input',
        primaryResolved.entity,
        primaryResolved.config,
        userSettings,
      ),
    ]);
    return { decisions, embeddings, transcription, image, audio, video, vision, audioInput, videoInput };
  }

  private buildOptionalTextClients(descriptors: ResolvedContextDescriptors, mediaPolicy: DotAgentsMediaIoPolicy, signal?: AbortSignal) {
    const toOptionalModel = (config: AiModelConfig | null) => (config ? this.toModelClient(config, signal, mediaPolicy) : undefined);
    return omitUndefinedFields({
      supportModel: toOptionalModel(descriptors.supportModelConfig),
      decisions: descriptors.decisions ? this.buildDecisionsClient(descriptors.decisions, signal) : undefined,
      embeddings: descriptors.embeddings
        ? this.buildEmbeddingsClientFromModel(descriptors.embeddings.model, descriptors.embeddings.credentialId, signal)
        : undefined,
      vision: toOptionalModel(descriptors.vision),
      audioInput: toOptionalModel(descriptors.audioInput),
      videoInput: toOptionalModel(descriptors.videoInput),
    });
  }

  private buildOptionalMediaClients(
    descriptors: ResolvedContextDescriptors,
    mediaPolicy: DotAgentsMediaIoPolicy,
    runLocalWhisper: LocalWhisperRunner | undefined,
    signal?: AbortSignal,
  ) {
    return omitUndefinedFields({
      transcription: descriptors.transcription?.model
        ? this.buildTranscriptionClientFromDescriptor(descriptors.transcription.model, descriptors.transcription.config, mediaPolicy, runLocalWhisper, signal)
        : undefined,
      image: descriptors.image ? this.buildImageClientFromConfig(descriptors.image.config, mediaPolicy, signal) : undefined,
      audio: descriptors.audio ? this.buildAudioClientFromConfig(descriptors.audio.config, mediaPolicy, signal) : undefined,
      video: descriptors.video ? this.buildVideoClientFromConfig(descriptors.video.config, mediaPolicy, signal) : undefined,
    });
  }

  private buildWorkspaceMeta<THost extends Record<string, unknown>>(
    input: BuildDotAgentsContextInput<THost>,
    descriptors: ResolvedContextDescriptors,
    globalAgentsRoot: string,
  ) {
    const projectRoot = input.projectRoot ?? null;
    return {
      projectId: input.projectId ?? null,
      projectRoot,
      agentsRoot: input.agentsRoot,
      globalAgentsRoot,
      cwd: input.cwd ?? projectRoot,
      ...(descriptors.subprojects.length > 0 ? { subprojects: descriptors.subprojects } : {}),
    };
  }

  private buildSessionMeta<THost extends Record<string, unknown>>(input: BuildDotAgentsContextInput<THost>, descriptors: ResolvedContextDescriptors) {
    return {
      runId: input.runId ?? null,
      conversationId: input.conversationId ?? null,
      taskId: input.taskId ?? null,
      principal: input.principal ?? null,
      ...omitUndefinedFields({
        userName: descriptors.userName ?? undefined,
        toolCallId: input.toolCallId || undefined,
      }),
    };
  }

  private assembleContextFromDescriptors<THost extends Record<string, unknown>>(
    input: BuildDotAgentsContextInput<THost>,
    descriptors: ResolvedContextDescriptors,
    actor: DotAgentsActor,
    globalAgentsRoot: string,
  ): DotAgentsContext<THost> {
    const mediaPolicy = this.buildMediaIoPolicy(input.projectRoot ?? null, globalAgentsRoot);
    const model = descriptors.primaryResolved.config
      ? this.toModelClient(descriptors.primaryResolved.config, input.signal, mediaPolicy)
      : createUnavailableModelClient();
    const textClients = this.buildOptionalTextClients(descriptors, mediaPolicy, input.signal);
    const mediaClients = this.buildOptionalMediaClients(descriptors, mediaPolicy, input.runLocalWhisper, input.signal);

    return {
      model,
      ...textClients,
      ...mediaClients,
      actor,
      workspace: this.buildWorkspaceMeta(input, descriptors, globalAgentsRoot),
      session: this.buildSessionMeta(input, descriptors),
      ...(input.signal ? { signal: input.signal } : {}),
      log: this.createLogger(actor),
      host: (input.host ?? ({} as THost)) as THost,
    };
  }

  /**
   * Resolves a single global capability slot (`transcriptCleanup`, `imageInput`,
   * `videoInput`, `audioInput`, `embeddings`) from `UserSettings.defaultCapabilityModels`
   * for ambient/out-of-project services without requiring an active chat conversation.
   */
  async resolveGlobalTextClient(
    slot: CapabilityModelSlot,
    requiredCapability: ModelCapability,
    options?: { signal?: AbortSignal; mediaRoot?: string | null },
  ): Promise<{ client: DotAgentsModelClient; modelId: string; modelName: string; providerName: string } | null> {
    const settings = await this.loadUserSettings();
    const resolved = await this.resolveCapabilityModel(null, slot, requiredCapability, settings);
    if (!resolved) return null;
    const globalAgentsRoot = resolveDotAgentsUserRoot();
    const mediaPolicy = this.buildMediaIoPolicy(options?.mediaRoot ?? null, globalAgentsRoot);
    const config = toAiModelConfig(resolved.model, resolved.credentialId);
    return {
      client: this.toModelClient(config, options?.signal, mediaPolicy),
      modelId: resolved.model.id,
      modelName: resolved.model.name,
      providerName: resolved.model.provider.name,
    };
  }

  async resolveGlobalEmbeddingsClient(signal?: AbortSignal): Promise<DotAgentsEmbeddingsClient | null> {
    const settings = await this.loadUserSettings();
    return (await this.resolveEmbeddingsClient(null, settings, signal)) ?? null;
  }

  async resolveGlobalDecisionsClient(overrideRef?: string | null, signal?: AbortSignal): Promise<DotAgentsDecisionsClient | null> {
    const descriptor = await this.resolveGlobalDecisionsDescriptor(overrideRef, signal);
    return descriptor?.client ?? null;
  }

  async resolveGlobalDecisionsDescriptor(
    overrideRef?: string | null,
    signal?: AbortSignal,
  ): Promise<{
    client: DotAgentsDecisionsClient;
    modelId: string;
    modelName: string;
    providerName: string;
    endpoint: string;
    apiKey: string | null;
  } | null> {
    const settings = await this.loadUserSettings();
    const resolved = await this.resolveCapabilityModel(overrideRef ?? null, 'decisions', 'decisions', settings);
    if (!resolved) return null;
    const descriptor = buildDecisionsDescriptorFromModel(resolved.model, resolved.credentialId);
    return {
      client: this.buildDecisionsClient(descriptor, signal),
      modelId: resolved.model.id,
      modelName: resolved.model.name,
      providerName: resolved.model.provider.name,
      endpoint: descriptor.kind === 'local-onnx' ? `local://onnx/${descriptor.model}` : resolveSystemOneEndpoint(descriptor.settings),
      apiKey: descriptor.kind === 'local-onnx' || descriptor.apiKey === 'local' ? null : descriptor.apiKey,
    };
  }

  async resolveGlobalAudioClient(options?: {
    modelRef?: string | null;
    signal?: AbortSignal;
    mediaRoot?: string | null;
  }): Promise<DotAgentsAudioClient | null> {
    const settings = await this.loadUserSettings();
    const globalAgentsRoot = resolveDotAgentsUserRoot();
    const mediaPolicy = this.buildMediaIoPolicy(options?.mediaRoot ?? null, globalAgentsRoot);
    return (await this.resolveAudioClient(options?.modelRef ?? null, settings, mediaPolicy, options?.signal)) ?? null;
  }

  async resolveGlobalLiveClient(options?: { modelRef?: string | null; signal?: AbortSignal; mediaRoot?: string | null }): Promise<{
    client: DotAgentsModelClient;
    modelId: string;
    modelName: string;
    providerName: string;
    baseUrl: string | null;
    apiKey: string | null;
    realtimeProtocol: 'gemini_live_ws' | 'openai_realtime_ws' | 'omni_ws' | 'omni_http';
  } | null> {
    const settings = await this.loadUserSettings();
    const resolved = await this.resolveCapabilityModel(options?.modelRef ?? null, 'live', 'live', settings);
    if (!resolved) return null;
    const globalAgentsRoot = resolveDotAgentsUserRoot();
    const mediaPolicy = this.buildMediaIoPolicy(options?.mediaRoot ?? null, globalAgentsRoot);
    const config = toAiModelConfig(resolved.model, resolved.credentialId);
    const baseUrl = config.provider.baseUrl?.trim() || null;
    const apiKey = config.provider.apiKey?.trim() || null;
    return {
      client: this.toModelClient(config, options?.signal, mediaPolicy),
      modelId: resolved.model.id,
      modelName: resolved.model.name,
      providerName: resolved.model.provider.name,
      baseUrl,
      apiKey,
      realtimeProtocol: inferLiveRealtimeProtocol(resolved.model.provider.name, resolved.model.name, baseUrl),
    };
  }

  async resolveGlobalTextClientByRef(
    modelRef: string | null | undefined,
    fallbackSlot: CapabilityModelSlot | null,
    requiredCapability: ModelCapability,
    options?: { signal?: AbortSignal; mediaRoot?: string | null },
  ): Promise<{ client: DotAgentsModelClient; modelId: string; modelName: string; providerName: string } | null> {
    const trimmed = modelRef?.trim() ?? '';
    if (trimmed === 'disabled') return null;

    const globalAgentsRoot = resolveDotAgentsUserRoot();
    const resolved = isExplicitOverrideRef(trimmed)
      ? await this.resolveExplicitTextModelByRef(trimmed, requiredCapability)
      : await this.resolveGlobalFallbackTextModel(fallbackSlot, requiredCapability, globalAgentsRoot);
    return resolved ? this.buildGlobalTextClientResult(resolved, globalAgentsRoot, options) : null;
  }

  async resolveGlobalFallbackTextClients(
    requiredCapability: 'text_generation' | 'image_input',
    options?: { excludeModelIds?: readonly string[]; signal?: AbortSignal; mediaRoot?: string | null; limit?: number },
  ): Promise<Array<{ client: DotAgentsModelClient; modelId: string; modelName: string; providerName: string }>> {
    if (!this.dataSource) return [];
    const excluded = new Set(options?.excludeModelIds ?? []);
    const limit = Math.max(1, Math.min(6, options?.limit ?? 3));
    const globalAgentsRoot = resolveDotAgentsUserRoot();

    const allGenerative = await this.dataSource.getRepository(ModelEntity).find({
      where: { interactionKind: 'generative' },
      relations: { provider: true },
    });

    const eligible = allGenerative.filter((candidate) => isEligibleFallbackTextCandidate(candidate, excluded, requiredCapability));

    eligible.sort((a, b) => scoreFallbackModelCandidate(b) - scoreFallbackModelCandidate(a));

    return eligible.slice(0, limit).map((entity) => this.buildGlobalTextClientResult({ config: toAiModelConfig(entity), entity }, globalAgentsRoot, options));
  }

  private async resolveExplicitTextModelByRef(
    trimmed: string,
    requiredCapability: ModelCapability,
  ): Promise<{ config: AiModelConfig; entity: ModelEntity } | null> {
    const entity = await this.findModelEntityByReference(trimmed, requiredCapability);
    return entity?.provider ? { config: toAiModelConfig(entity), entity } : null;
  }

  private async resolveGlobalFallbackTextModel(
    fallbackSlot: CapabilityModelSlot | null,
    requiredCapability: ModelCapability,
    globalAgentsRoot: string,
  ): Promise<{ config: AiModelConfig; entity: ModelEntity } | null> {
    const settings = await this.loadUserSettings();
    if (fallbackSlot) {
      const resolved = await this.resolveCapabilityModel(null, fallbackSlot, requiredCapability, settings);
      return resolved ? { config: toAiModelConfig(resolved.model, resolved.credentialId), entity: resolved.model } : null;
    }
    if (requiredCapability !== 'text_generation') return null;
    const primary = await this.resolvePrimaryModel({ agentsRoot: globalAgentsRoot }, null);
    return primary.config && primary.entity?.provider ? { config: primary.config, entity: primary.entity } : null;
  }

  private buildGlobalTextClientResult(
    resolved: { config: AiModelConfig; entity: ModelEntity },
    globalAgentsRoot: string,
    options?: { signal?: AbortSignal; mediaRoot?: string | null },
  ): {
    client: DotAgentsModelClient;
    modelId: string;
    modelName: string;
    providerName: string;
    baseUrl: string | null;
    apiKey: string | null;
    authHeaderEntries: Array<[string, string]>;
  } {
    const mediaPolicy = this.buildMediaIoPolicy(options?.mediaRoot ?? null, globalAgentsRoot);
    const authHeaderEntries: Array<[string, string]> = [];
    for (const field of resolved.config.provider.authFields ?? []) {
      if (field.target === 'header' && field.value?.trim()) {
        authHeaderEntries.push([field.name, `${field.prefix ?? ''}${field.value}`]);
      }
    }
    return {
      client: this.toModelClient(resolved.config, options?.signal, mediaPolicy),
      modelId: resolved.entity.id,
      modelName: resolved.entity.name,
      providerName: resolved.entity.provider.name,
      baseUrl: resolved.config.provider.baseUrl?.trim() || null,
      apiKey: resolved.config.provider.apiKey?.trim() || null,
      authHeaderEntries,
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

  private async loadUserSettings(): Promise<UserSettingsEntity | null> {
    if (!this.dataSource) return null;
    const now = Date.now();
    if (this.userSettingsCache && this.userSettingsCache.expiresAt > now) {
      return this.userSettingsCache.value;
    }
    const settings = await this.dataSource
      .getRepository(UserSettingsEntity)
      .findOne({ where: {} })
      .catch(() => null);
    this.userSettingsCache = { value: settings, expiresAt: now + CONTEXT_CACHE_TTL_MS };
    return settings;
  }

  private async loadProjectById(projectId: string | null): Promise<ProjectEntity | null> {
    if (!projectId || !this.dataSource) return null;
    const now = Date.now();
    const cached = readTimedCache(this.projectCache, projectId, now);
    if (cached.hit) return cached.value;
    const project = await this.dataSource
      .getRepository(ProjectEntity)
      .findOneBy({ id: projectId as UUID })
      .catch(() => null);
    writeTimedCache(this.projectCache, projectId, project, now);
    return project;
  }

  private async resolveAgentCapabilityModels(input: BuildDotAgentsContextInput<Record<string, unknown>>): Promise<AgentCapabilityModelsConfig | null> {
    if (input.agentModels !== undefined) return input.agentModels;
    if (!input.agentId || !this.dataSource) return null;
    const now = Date.now();
    const cached = readTimedCache(this.agentCapabilityCache, input.agentId, now);
    if (cached.hit) return cached.value;
    const agent = await this.dataSource
      .getRepository(AgentEntity)
      .findOne({
        where: { id: input.agentId as UUID },
        select: { id: true, capabilityModels: true },
      })
      .catch(() => null);
    const value = agent?.capabilityModels ?? null;
    writeTimedCache(this.agentCapabilityCache, input.agentId, value, now);
    return value;
  }

  private resolveSubprojectEntry(base: string, item: { name?: string; path: string }): { name: string; path: string; root: string } | null {
    const candidate = resolve(base, item.path);
    const rel = relative(base, candidate);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
    return { name: item.name ?? item.path, path: item.path, root: candidate };
  }

  private extractProjectSubprojects(project: ProjectEntity | null, projectRoot: string | null): Array<{ name: string; path: string; root: string }> {
    if (!project || !projectRoot || !isAbsolute(projectRoot)) return [];
    const base = resolve(projectRoot);
    return (project.subprojects ?? [])
      .map((item) => this.resolveSubprojectEntry(base, item))
      .filter((entry): entry is { name: string; path: string; root: string } => entry !== null);
  }

  private resolveUserFirstName(settings: UserSettingsEntity | null): string | null {
    if (settings) {
      const identity = resolveAuthorIdentity(settings);
      const first = identity.authorName.trim().split(/\s+/)[0];
      if (first && first.toLowerCase() !== 'local') return first;
    }
    try {
      const osUser = userInfo().username?.trim();
      return osUser || null;
    } catch {
      return null;
    }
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
    const now = Date.now();
    const cached = readTimedCache(this.modelByIdCache, modelId, now);
    const model = cached.hit
      ? cached.value
      : await this.dataSource
          .getRepository(ModelEntity)
          .findOne({
            where: { id: modelId as UUID },
            relations: { provider: true },
          })
          .catch(() => null);
    if (!cached.hit) writeTimedCache(this.modelByIdCache, modelId, model, now);
    if (!model?.provider) return null;
    if (requiredCapability && !modelHasCapability(model, requiredCapability)) return null;
    return model;
  }

  private async loadModelsByName(dataSource: DataSource, modelName: string): Promise<ModelEntity[]> {
    const now = Date.now();
    const cached = readTimedCache(this.modelsByNameCache, modelName, now);
    if (cached.hit) return cached.value;
    const models = await dataSource.getRepository(ModelEntity).find({
      where: { name: modelName },
      relations: { provider: true },
    });
    writeTimedCache(this.modelsByNameCache, modelName, models, now);
    return models;
  }

  private async findModelEntityByReference(reference: string, requiredCapability?: ModelCapability): Promise<ModelEntity | null> {
    if (!this.dataSource) return null;
    const trimmed = reference.trim();
    if (!trimmed) return null;

    const byId = await this.findModelEntityById(trimmed, requiredCapability);
    if (byId) return byId;

    const { modelName, providerHint } = parseModelReference(trimmed);
    const models = await this.loadModelsByName(this.dataSource, modelName);
    return selectMatchingModelEntity(models, providerHint, requiredCapability);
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

  private async resolveProjectSystemOneDescriptor(projectId: string | null, project: ProjectEntity | null): Promise<ResolvedDecisionsDescriptor | null> {
    if (!projectId || !project?.systemOneSettings?.enabled || !this.secrets) return null;
    const principalId = await this.secrets.resolvePrincipalId();
    const apiKey = await this.secrets.resolveUserProjectByName(principalId, projectId, project.systemOneSettings.secretName);
    return apiKey?.trim() ? { kind: 'http', settings: project.systemOneSettings, apiKey: apiKey.trim() } : null;
  }

  private async resolveDecisionsDescriptor(
    projectId: string | null,
    project: ProjectEntity | null,
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
  ): Promise<ResolvedDecisionsDescriptor | null> {
    const trimmedOverride = overrideRef?.trim() ?? '';
    if (trimmedOverride === 'disabled' || !this.dataSource) return null;

    if (isExplicitOverrideRef(trimmedOverride)) {
      const model = await this.findModelEntityByReference(trimmedOverride, 'decisions');
      if (model?.provider) return buildDecisionsDescriptorFromModel(model);
      this.logger.warn({ decisionsOverride: trimmedOverride }, 'Decisions model reference did not match any configured decisions model.');
    }

    const fromProject = await this.resolveProjectSystemOneDescriptor(projectId, project);
    if (fromProject) return fromProject;

    const fromDefault = await this.resolveCapabilityModel(null, 'decisions', 'decisions', settings);
    return fromDefault ? buildDecisionsDescriptorFromModel(fromDefault.model, fromDefault.credentialId) : null;
  }

  private async resolveEmbeddingsDescriptor(overrideRef: string | null, settings: UserSettingsEntity | null): Promise<ResolvedEmbeddingsDescriptor | null> {
    const resolved = await this.resolveCapabilityModel(overrideRef, 'embeddings', 'embeddings', settings);
    return resolved ?? null;
  }

  private async resolveEmbeddingsClient(
    overrideRef: string | null,
    settings: UserSettingsEntity | null,
    defaultSignal?: AbortSignal,
  ): Promise<DotAgentsEmbeddingsClient | undefined> {
    const resolved = await this.resolveEmbeddingsDescriptor(overrideRef, settings);
    if (!resolved) return undefined;
    return this.buildEmbeddingsClientFromModel(resolved.model, resolved.credentialId, defaultSignal);
  }

  private buildDecisionsClient(descriptor: ResolvedDecisionsDescriptor, defaultSignal?: AbortSignal): DotAgentsDecisionsClient {
    if (descriptor.kind === 'local-onnx') {
      const onnx = this.localOnnx;
      const model = descriptor.model;
      return {
        predicate: (input) => {
          if (!onnx) throw new Error('LOCAL_ONNX_DECISIONS_UNAVAILABLE');
          return onnx.decidePredicate(model, input);
        },
        choice: (input) => {
          if (!onnx) throw new Error('LOCAL_ONNX_DECISIONS_UNAVAILABLE');
          return onnx.decideChoice(model, input);
        },
        score: (input) => {
          if (!onnx) throw new Error('LOCAL_ONNX_DECISIONS_UNAVAILABLE');
          return onnx.decideScore(model, input);
        },
        askMany: (input) => {
          if (!onnx) throw new Error('LOCAL_ONNX_DECISIONS_UNAVAILABLE');
          return onnx.decideBatch(model, input);
        },
      };
    }
    return createDotAgentsDecisionsClient({ settings: descriptor.settings, apiKey: descriptor.apiKey, defaultSignal });
  }

  private buildEmbeddingsClientFromModel(modelEntity: ModelEntity, credentialId?: string | null, defaultSignal?: AbortSignal): DotAgentsEmbeddingsClient {
    const provider = modelEntity.provider;
    if (provider.name === ProviderName.LOCAL_ONNX) {
      const onnx = this.localOnnx;
      const model = modelEntity.name;
      return {
        backend: 'local-onnx',
        model,
        async embed(input, options) {
          const texts = typeof input === 'string' ? [input] : [...input];
          if (texts.length === 0) return { vectors: [], model, dimension: 0 };
          if (!onnx) throw new Error('LOCAL_ONNX_EMBEDDINGS_UNAVAILABLE');
          const vectors = await onnx.embed(model, texts, options?.mode);
          return { vectors, model, dimension: vectors[0]?.length ?? 0 };
        },
      };
    }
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

  private async resolveMediaSlotDescriptor(
    overrideRef: string | null,
    slot: CapabilityModelSlot,
    requiredCapability: ModelCapability,
    settings: UserSettingsEntity | null,
  ): Promise<ResolvedMediaDescriptor | null> {
    const resolved = await this.resolveCapabilityModel(overrideRef, slot, requiredCapability, settings);
    return resolved ? { config: toAiModelConfig(resolved.model, resolved.credentialId), model: resolved.model } : null;
  }

  private buildImageClientFromConfig(config: AiModelConfig, mediaPolicy: DotAgentsMediaIoPolicy, defaultSignal?: AbortSignal): DotAgentsImageClient {
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    return createDotAgentsImageClient({
      id,
      modelName: config.name,
      provider,
      baseUrl: config.provider.baseUrl,
      apiKey: config.provider.apiKey,
      authFields: config.provider.authFields,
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
    const resolved = await this.resolveMediaSlotDescriptor(overrideRef, 'audioGeneration', 'audio_generation', settings);
    return resolved ? this.buildAudioClientFromConfig(resolved.config, mediaPolicy, defaultSignal) : undefined;
  }

  private buildAudioClientFromConfig(config: AiModelConfig, mediaPolicy: DotAgentsMediaIoPolicy, defaultSignal?: AbortSignal): DotAgentsAudioClient {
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

  private buildVideoClientFromConfig(config: AiModelConfig, mediaPolicy: DotAgentsMediaIoPolicy, defaultSignal?: AbortSignal): DotAgentsVideoClient {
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

  private async resolveTranscriptionDescriptor(overrideRef: string | null, settings: UserSettingsEntity | null): Promise<ResolvedMediaDescriptor | null> {
    const trimmed = overrideRef?.trim() ?? '';
    if (trimmed === 'disabled') return null;

    let resolved = await this.resolveCapabilityModel(overrideRef, 'transcription', 'transcription', settings);
    if (!resolved && isExplicitOverrideRef(trimmed)) {
      const audioFallback = await this.findModelEntityByReference(trimmed, 'audio_input');
      if (audioFallback?.provider) resolved = { model: audioFallback };
    }
    return resolved ? { config: toAiModelConfig(resolved.model, resolved.credentialId), model: resolved.model } : null;
  }

  private buildTranscriptionClientFromDescriptor(
    model: ModelEntity,
    config: AiModelConfig,
    mediaPolicy: DotAgentsMediaIoPolicy,
    runLocalWhisper?: LocalWhisperRunner,
    defaultSignal?: AbortSignal,
  ): DotAgentsTranscriptionClient {
    const provider = config.provider.name;
    const id = config.name.includes('/') ? config.name : `${provider}/${config.name}`;
    const isWhisperLocal = provider === ProviderName.WHISPER_LOCAL || provider === ProviderName.LOCAL_ONNX;
    const isAudioLlm = !modelHasCapability(model, 'transcription') && modelHasCapability(model, 'audio_input');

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

  private async resolveMultimodalInputConfig(
    overrideRef: string | null,
    slot: CapabilityModelSlot,
    requiredCapability: ModelCapability,
    activeEntity: ModelEntity | null,
    activeConfig: AiModelConfig | null,
    settings: UserSettingsEntity | null,
  ): Promise<AiModelConfig | null> {
    const trimmed = overrideRef?.trim() ?? '';
    if (trimmed === 'disabled') return null;

    const resolved = await this.resolveCapabilityModel(overrideRef, slot, requiredCapability, settings);
    if (resolved) return toAiModelConfig(resolved.model, resolved.credentialId);

    if (activeConfig && activeEntity && modelHasCapability(activeEntity, requiredCapability)) {
      return activeConfig;
    }

    return null;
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

type LiveRealtimeProtocol = 'gemini_live_ws' | 'openai_realtime_ws' | 'omni_ws' | 'omni_http';

const LOCAL_OMNI_PROVIDERS = new Set<string>([
  ProviderName.OLLAMA,
  ProviderName.LMSTUDIO,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
  'local',
  'mlx',
  'openai-compat',
  'openai-compatible',
]);

const GEMINI_LIVE_PROVIDERS = new Set<string>([ProviderName.GOOGLE, ProviderName.GOOGLE_VERTEX]);
const OPENAI_REALTIME_PROVIDERS = new Set<string>([ProviderName.OPENAI, 'openai-account']);
const LOCAL_HOST_URL_PATTERN = /^https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0|192\.168\.|10\.)/i;

function isLocalOmniEndpoint(provider: string, baseUrl?: string | null): boolean {
  if (LOCAL_OMNI_PROVIDERS.has(provider)) return true;
  return Boolean(baseUrl && LOCAL_HOST_URL_PATTERN.test(baseUrl.trim()));
}

function inferLiveRealtimeProtocol(providerName: string, modelName: string, baseUrl?: string | null): LiveRealtimeProtocol {
  const provider = providerName.trim().toLowerCase();
  const model = modelName.trim();

  if (GEMINI_LIVE_PROVIDERS.has(provider) && /live|native[-_]?audio/i.test(model)) {
    return 'gemini_live_ws';
  }
  if (OPENAI_REALTIME_PROVIDERS.has(provider) && /realtime/i.test(model)) {
    return 'openai_realtime_ws';
  }
  if (isLocalOmniEndpoint(provider, baseUrl) && /omni/i.test(model)) {
    return 'omni_ws';
  }
  return 'omni_http';
}

const EXCLUDED_FALLBACK_PROVIDERS = new Set<string>(['custom-models', ProviderName.WHISPER_LOCAL, ProviderName.TYPESAFE]);

function matchesFallbackCapability(candidate: ModelEntity, requiredCapability: 'text_generation' | 'image_input'): boolean {
  if (!modelHasCapability(candidate, requiredCapability)) return false;
  if (requiredCapability !== 'image_input') return true;
  return (
    modelHasCapability(candidate, 'text_generation') && !modelHasCapability(candidate, 'image_generation') && !modelHasCapability(candidate, 'video_generation')
  );
}

function isEligibleFallbackTextCandidate(
  candidate: ModelEntity,
  excluded: ReadonlySet<string>,
  requiredCapability: 'text_generation' | 'image_input',
): boolean {
  const provider = candidate.provider;
  if (!provider || excluded.has(candidate.id)) return false;
  if (EXCLUDED_FALLBACK_PROVIDERS.has(provider.name.toLowerCase()) || isBatchOnlyModelName(candidate.name)) return false;
  if (!matchesFallbackCapability(candidate, requiredCapability)) return false;
  if (provider.configurationRequired && !extractProviderApiKey(provider)) return false;
  return Boolean(provider.baseUrl?.trim());
}

function scoreFallbackModelCandidate(model: ModelEntity): number {
  const name = model.name.toLowerCase();
  const provider = model.provider?.name.toLowerCase() ?? '';
  let score = 0;
  if (name === 'free::auto' || provider === 'free-auto' || provider === 'models-proxy') score += 120;
  if (name === 'kilo-auto/free' || name === 'openrouter/free') score += 90;
  if (name.includes('nemotron-3.5-super-vl') || name.includes('nemotron-3.5-lightning')) score += 75;
  if (name.includes('flint-latest') || name.includes('laguna-xs')) score += 65;
  if (name.includes('solar-mini') || name.includes('particle-1')) score -= 30;
  if (extractProviderApiKey(model.provider)) score += 50;
  if (provider === 'kilo-gateway' || provider === 'ovhcloud' || provider === 'opencode-zen') score += 20;
  if (model.supportsTools) score += 10;
  return score;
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

function buildDecisionsDescriptorFromModel(model: ModelEntity, credentialId?: string | null): ResolvedDecisionsDescriptor {
  const provider = model.provider;
  if (provider.name === ProviderName.LOCAL_ONNX) {
    return { kind: 'local-onnx', model: model.name };
  }
  const providerKind: ProjectSystemOneSettings['provider'] = provider.name === ProviderName.TYPESAFE ? 'typesafe-systemone' : 'openai-compat';
  const apiKey = extractProviderApiKey(provider, credentialId);
  const baseUrl = (provider.baseUrl?.trim() || defaultBaseUrlForProvider(providerKind)).replace(/\/+$/, '');
  return {
    kind: 'http',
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
  };
}

function toAiModelConfig(model: ModelEntity, credentialId?: string | null): AiModelConfig {
  const effectiveCredentialId = credentialId ?? model.credentialId ?? undefined;
  const apiKey = extractProviderApiKey(model.provider, effectiveCredentialId);
  return {
    id: model.id,
    name: model.name,
    provider: {
      name: model.provider.name,
      apiKey,
      baseUrl: model.provider.baseUrl ?? '',
      authFields: effectiveCredentialId ? [] : (model.provider.authFields ?? []),
      configurationRequired: model.provider.configurationRequired,
      ...(effectiveCredentialId ? { credentialId: effectiveCredentialId } : {}),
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

const CASCADED_MODEL_SLOTS: readonly (keyof AgentCapabilityModelsConfig)[] = [
  'support',
  'decisions',
  'embeddings',
  'transcription',
  'image',
  'vision',
  'audio',
  'audioInput',
  'video',
  'videoInput',
];

function mergeCascadedSlotValues(overrides: Partial<DotAgentsModelsConfig>, agentSlots: Partial<AgentCapabilityModelsConfig>): Record<string, string | null> {
  const merged: Record<string, string | null> = {};
  if (overrides.model) merged.model = overrides.model;
  for (const slot of CASCADED_MODEL_SLOTS) {
    const resolved = resolveCascadedModelSlot(overrides[slot], agentSlots[slot]);
    if (resolved) merged[slot] = resolved;
  }
  return merged;
}

function mergeCascadedModelsConfig(
  overrideModels: DotAgentsModelsConfig | null | undefined,
  agentModels: AgentCapabilityModelsConfig | null | undefined,
): DotAgentsModelsConfig | null {
  if (!overrideModels && !agentModels) return null;
  const merged = mergeCascadedSlotValues(overrideModels ?? {}, agentModels ?? {});
  return Object.keys(merged).length > 0 ? (merged as DotAgentsModelsConfig) : null;
}
