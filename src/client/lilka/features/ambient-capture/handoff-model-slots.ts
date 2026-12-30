import { providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import type { HandoffPieceId, HandoffPiecePreflightStatus } from '@/shared/models/handoff.schema';
import { isBatchOnlyModelName, type ModelCapabilitySubject, modelHasCapability, normalizeModalityList } from '@/shared/models/model-capabilities';

export type ModelOriginKind = 'local' | 'remote' | 'acp';

export interface SlotCatalogModel extends ModelCapabilitySubject {
  readonly id: string;
  readonly name: string;
  readonly provider?: {
    readonly id?: string | null;
    readonly name?: string | null;
    readonly billingMode?: string | null;
  } | null;
}

export interface SlotProviderInfo {
  readonly id: string;
  readonly name: string;
  readonly baseUrl?: string | null;
  readonly billingMode?: string | null;
  readonly hasApiKey?: boolean;
  readonly authFields?: ReadonlyArray<{ readonly configured?: boolean }>;
  readonly credentials?: ReadonlyArray<{ readonly id: string; readonly name: string; readonly configured?: boolean }>;
}

export interface GlobalCapabilitySlotsSnapshot {
  readonly transcription?: string | null;
  readonly audioGeneration?: string | null;
  readonly transcriptCleanup?: string | null;
  readonly imageInput?: string | null;
  readonly decisions?: string | null;
  readonly live?: string | null;
}

export type SlotResolutionStatus = 'ready' | 'configured' | 'error' | 'unavailable' | 'disabled' | 'unconfigured';

export interface ResolvedHandoffSlot {
  readonly piece: HandoffPieceId;
  readonly status: SlotResolutionStatus;
  readonly selectValue: string;
  readonly selectedModel: SlotCatalogModel | null;
  readonly runtimeModelLabel: string | null;
  readonly origin: ModelOriginKind | null;
  readonly inheritedFromConsole: boolean;
  readonly latencyMs: number | null;
  readonly errorReason: string | null;
  readonly canClear: boolean;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const LOCAL_PROVIDER_NAMES = new Set(['whisper-local', 'local-onnx', 'ollama', 'mlx', 'lmstudio', 'vllm-local', 'laya-local']);

function isLoopbackUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  if (rawUrl.startsWith('local://')) return true;
  try {
    return LOOPBACK_HOSTS.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function classifyModelOrigin(model: SlotCatalogModel | null, provider: SlotProviderInfo | null): ModelOriginKind | null {
  if (!model && !provider) return null;
  const providerName = (provider?.name ?? model?.provider?.name ?? '').trim().toLowerCase();
  if (providerName === 'acp' || providerName.startsWith('acp-') || providerName.endsWith('-acp')) return 'acp';
  const billingMode = (provider?.billingMode ?? model?.provider?.billingMode ?? '').trim().toLowerCase();
  if (billingMode === 'local') return 'local';
  if (LOCAL_PROVIDER_NAMES.has(providerName) || providerName.endsWith('-local')) return 'local';
  if (isLoopbackUrl(provider?.baseUrl)) return 'local';
  return 'remote';
}

export function classifyRuntimeLabelOrigin(modelLabel: string | null | undefined): ModelOriginKind | null {
  const trimmed = modelLabel?.trim().toLowerCase();
  if (!trimmed) return null;
  const prefix = trimmed.split('/')[0] ?? '';
  if (prefix === 'acp' || prefix.startsWith('acp-') || prefix.endsWith('-acp')) return 'acp';
  if (LOCAL_PROVIDER_NAMES.has(prefix) || prefix.endsWith('-local')) return 'local';
  return 'remote';
}

/**
 * Formats an explicit `provider / model` label without repeating the provider prefix
 * when the model name already begins with `<provider>/`.
 */
export function formatExplicitModelLabel(model: Pick<SlotCatalogModel, 'name' | 'provider'>): string {
  const rawProvider = model.provider?.name?.trim() ?? '';
  const displayProvider = rawProvider ? providerDisplayName(rawProvider) : '';
  const trimmedName = model.name.trim();
  const bareName =
    rawProvider && trimmedName.toLowerCase().startsWith(`${rawProvider.toLowerCase()}/`) ? trimmedName.slice(rawProvider.length + 1) : trimmedName;
  return displayProvider ? `${displayProvider} / ${bareName}` : bareName;
}

export function globalSlotModelIdForPiece(piece: HandoffPieceId, globalSlots: GlobalCapabilitySlotsSnapshot | undefined): string | null {
  if (!globalSlots) return null;
  switch (piece) {
    case 'decisions':
      return globalSlots.decisions ?? null;
    case 'llm':
      return globalSlots.transcriptCleanup ?? null;
    case 'image':
      return globalSlots.imageInput ?? null;
    case 'voiceStt':
      return globalSlots.transcription ?? null;
    case 'voiceTts':
      return globalSlots.audioGeneration ?? null;
    case 'live':
      return globalSlots.live ?? null;
  }
}

function findProviderForModel(model: SlotCatalogModel | null, providers: readonly SlotProviderInfo[]): SlotProviderInfo | null {
  if (!model?.provider) return null;
  const byId = model.provider.id ? providers.find((item) => item.id === model.provider?.id) : undefined;
  if (byId) return byId;
  const name = model.provider.name?.trim().toLowerCase();
  return name ? (providers.find((item) => item.name.trim().toLowerCase() === name) ?? null) : null;
}

function isNonConfiguredReason(reason: string | null | undefined): boolean {
  if (!reason) return false;
  return /^(não configurado|not configured|unconfigured|stt não configurado)$/i.test(reason.trim());
}

export function resolveHandoffSlotState({
  piece,
  rawBinding,
  globalSlots,
  models,
  providers,
  preflight,
}: {
  piece: HandoffPieceId;
  rawBinding: string | undefined;
  globalSlots: GlobalCapabilitySlotsSnapshot | undefined;
  models: readonly SlotCatalogModel[];
  providers: readonly SlotProviderInfo[];
  preflight: HandoffPiecePreflightStatus | undefined;
}): ResolvedHandoffSlot {
  const normalized = rawBinding?.trim() ?? 'default';

  if (normalized === 'disabled') {
    return {
      piece,
      status: 'disabled',
      selectValue: 'disabled',
      selectedModel: null,
      runtimeModelLabel: null,
      origin: null,
      inheritedFromConsole: false,
      latencyMs: null,
      errorReason: null,
      canClear: false,
    };
  }

  const isLegacyDefault = normalized === '' || normalized === 'default' || normalized === 'inherit';
  const targetModelId = isLegacyDefault ? globalSlotModelIdForPiece(piece, globalSlots) : normalized;
  const selectedModel = targetModelId ? (models.find((item) => item.id === targetModelId) ?? null) : null;

  if (!isLegacyDefault && !selectedModel) {
    return {
      piece,
      status: 'unavailable',
      selectValue: normalized,
      selectedModel: null,
      runtimeModelLabel: preflight?.modelLabel ?? null,
      origin: classifyRuntimeLabelOrigin(preflight?.modelLabel),
      inheritedFromConsole: false,
      latencyMs: preflight?.latencyMs ?? null,
      errorReason: preflight?.reason ?? null,
      canClear: true,
    };
  }

  if (isLegacyDefault && !selectedModel) {
    const runtimeLabel = preflight?.modelLabel?.trim() || null;
    const hasPreflightError = Boolean(preflight && !preflight.available && preflight.reason && !isNonConfiguredReason(preflight.reason));
    if (runtimeLabel) {
      return {
        piece,
        status: preflight?.available ? 'ready' : hasPreflightError ? 'error' : 'configured',
        selectValue: '',
        selectedModel: null,
        runtimeModelLabel: runtimeLabel,
        origin: classifyRuntimeLabelOrigin(runtimeLabel),
        inheritedFromConsole: true,
        latencyMs: preflight?.latencyMs && preflight.latencyMs > 0 ? preflight.latencyMs : null,
        errorReason: hasPreflightError ? (preflight?.reason ?? null) : null,
        canClear: true,
      };
    }

    return {
      piece,
      status: 'unconfigured',
      selectValue: '',
      selectedModel: null,
      runtimeModelLabel: null,
      origin: null,
      inheritedFromConsole: false,
      latencyMs: null,
      errorReason: hasPreflightError ? (preflight?.reason ?? null) : null,
      canClear: false,
    };
  }

  const provider = findProviderForModel(selectedModel, providers);
  const origin = classifyModelOrigin(selectedModel, provider);
  const hasPreflightFailure = Boolean(preflight && !preflight.available && preflight.reason && !isNonConfiguredReason(preflight.reason));
  const status: SlotResolutionStatus = hasPreflightFailure ? 'error' : preflight?.available ? 'ready' : 'configured';

  return {
    piece,
    status,
    selectValue: selectedModel?.id ?? '',
    selectedModel,
    runtimeModelLabel: preflight?.modelLabel ?? null,
    origin,
    inheritedFromConsole: isLegacyDefault,
    latencyMs: preflight?.latencyMs && preflight.latencyMs > 0 ? preflight.latencyMs : null,
    errorReason: hasPreflightFailure ? (preflight?.reason ?? null) : null,
    canClear: true,
  };
}

const DEDICATED_VISION_NAME_PATTERN =
  /(?:(?:^|[/_.-])(?:vl|vision|pixtral|llava|bakllava|moondream|minicpm[-_]?v|internvl\d*|florence|blip|trocr|donut|nougat|olmocr|dots\.ocr|ui[-_]?tars|uground|os[-_]?atlas|showui|aria[-_]?ui)|\dvl)(?:$|[/_.:-])/i;

const GENERIC_AUTO_ROUTER_PATTERN = /(?:^|\/)(?:auto|auto[-_](?:beta|code|chat|coding|reasoning)|free)(?:$|:)/i;

const MUSIC_OR_SFX_AUDIO_PATTERN =
  /(?:^|[/_-])(?:lyria|musicgen|audiogen|stable[-_]?audio|riffusion|ace[-_]?step|mmaudio|audio[-_]?ldm|eleven[-_]?sfx|sound[-_]?effects)(?:$|[/_.-])/i;

export function isDedicatedVisionModel(model: Pick<SlotCatalogModel, 'name' | 'pipelineTag'>): boolean {
  const tag = model.pipelineTag?.trim().toLowerCase() ?? '';
  if (tag === 'image-to-text') return true;
  return DEDICATED_VISION_NAME_PATTERN.test(model.name.trim());
}

const AUTO_ROUTER_PROVIDERS = new Set(['openrouter', 'kimchi', 'kilo-gateway', 'vaaya']);
const AUTO_ROUTER_EXACT_PROVIDERS = new Set(['free-auto', 'custom-models']);
const AUTO_ROUTER_NAMES = new Set(['openrouter/free', 'openrouter/auto']);

export function isGenericAutoRouterModel(model: Pick<SlotCatalogModel, 'name' | 'provider'>): boolean {
  const provider = model.provider?.name?.trim().toLowerCase() ?? '';
  const name = model.name.trim().toLowerCase();
  if (AUTO_ROUTER_EXACT_PROVIDERS.has(provider) || AUTO_ROUTER_NAMES.has(name) || name.startsWith('openrouter/auto-')) return true;
  return AUTO_ROUTER_PROVIDERS.has(provider) && GENERIC_AUTO_ROUTER_PATTERN.test(name);
}

export function isMusicOrSfxAudioModel(model: Pick<SlotCatalogModel, 'name' | 'pipelineTag'>): boolean {
  const tag = model.pipelineTag?.trim().toLowerCase() ?? '';
  if (tag === 'text-to-audio') return true;
  return MUSIC_OR_SFX_AUDIO_PATTERN.test(model.name.trim());
}

function isEligibleLlmModel(model: SlotCatalogModel): boolean {
  if (model.interactionKind === 'media') return false;
  const outputs = new Set(normalizeModalityList(model.outputModalities));
  return !outputs.has('image') && !outputs.has('video') && modelHasCapability(model, 'text_generation');
}

function isEligibleVisionModel(model: SlotCatalogModel): boolean {
  if ((model.interactionKind && model.interactionKind !== 'generative') || isGenericAutoRouterModel(model)) return false;
  return (
    modelHasCapability(model, 'image_input') &&
    modelHasCapability(model, 'text_generation') &&
    !modelHasCapability(model, 'image_generation') &&
    !modelHasCapability(model, 'video_generation')
  );
}

function isEligibleTtsModel(model: SlotCatalogModel): boolean {
  return modelHasCapability(model, 'audio_generation') && !modelHasCapability(model, 'live') && !isMusicOrSfxAudioModel(model);
}

function isEligibleLiveModel(model: SlotCatalogModel): boolean {
  return modelHasCapability(model, 'live') && !isGenericAutoRouterModel(model);
}

const PIECE_ELIGIBILITY_PREDICATES: Record<Exclude<HandoffPieceId, 'voiceStt'>, (model: SlotCatalogModel) => boolean> = {
  decisions: (model) => modelHasCapability(model, 'decisions'),
  llm: isEligibleLlmModel,
  image: isEligibleVisionModel,
  voiceTts: isEligibleTtsModel,
  live: isEligibleLiveModel,
};

export function isModelEligibleForHandoffPiece(model: SlotCatalogModel, piece: Exclude<HandoffPieceId, 'voiceStt'>): boolean {
  if (isBatchOnlyModelName(model.name)) return false;
  return PIECE_ELIGIBILITY_PREDICATES[piece](model);
}

export function getEligibleModelsForHandoffPiece(piece: Exclude<HandoffPieceId, 'voiceStt'>, models: readonly SlotCatalogModel[]): SlotCatalogModel[] {
  return models
    .filter((model) => isModelEligibleForHandoffPiece(model, piece))
    .sort((left, right) => formatExplicitModelLabel(left).localeCompare(formatExplicitModelLabel(right)));
}

export function partitionHandoffVisionModels(models: readonly SlotCatalogModel[]): {
  dedicated: SlotCatalogModel[];
  multimodal: SlotCatalogModel[];
} {
  const dedicated: SlotCatalogModel[] = [];
  const multimodal: SlotCatalogModel[] = [];
  for (const model of models) {
    if (isDedicatedVisionModel(model)) dedicated.push(model);
    else multimodal.push(model);
  }
  const byLabel = (left: SlotCatalogModel, right: SlotCatalogModel) => formatExplicitModelLabel(left).localeCompare(formatExplicitModelLabel(right));
  dedicated.sort(byLabel);
  multimodal.sort(byLabel);
  return { dedicated, multimodal };
}
