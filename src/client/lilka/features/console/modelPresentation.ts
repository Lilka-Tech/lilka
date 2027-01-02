import type { ChipTone } from '@/client/lilka/components/atoms/Chip';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { listModelCapabilities, type ModelCapability, type ModelInteractionKind } from '@/shared/models/model-capabilities';
import { listDisplayPipelineTasks, type ModelPipelineSubject, type ModelPipelineTask, resolveModelPipelineTasks } from '@/shared/models/model-pipeline-tasks';

export type { ModelInteractionKind, ModelPipelineTask };

export type ModelListItem = {
  id: string;
  name: string;
  interactionKind?: ModelInteractionKind | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
  pipelineTag?: string | null;
  capabilitiesManualOverride?: boolean | null;
  contextWindow?: number | null;
  openRouterId?: string | null;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
  pricePerMTokensCachedIn?: number | null;
  provider?: {
    id: string;
    name: string;
    billingMode: 'local' | 'metered' | 'subscription' | 'unknown';
  } | null;
};

export type ModelCapabilityChip = {
  capability: ModelCapability;
  label: string;
  tone: ChipTone;
};

export type ModelPipelineTaskChip = {
  task: ModelPipelineTask;
  label: string;
  description: string;
  tone: ChipTone;
};

const PIPELINE_TASK_TONES: Record<ModelPipelineTask, ChipTone> = {
  'text-generation': 'default',
  'image-text-to-text': 'info',
  'image-to-text': 'info',
  'audio-text-to-text': 'info',
  'video-text-to-text': 'info',
  'any-to-any': 'accent',
  'text-to-image': 'accent',
  'image-to-image': 'accent',
  'text-to-speech': 'accent',
  'text-to-audio': 'accent',
  'automatic-speech-recognition': 'ok',
  'text-to-video': 'accent',
  'image-to-video': 'accent',
  'feature-extraction': 'info',
  'closed-decision': 'accent',
};

export function pipelineTaskTone(task: ModelPipelineTask): ChipTone {
  return PIPELINE_TASK_TONES[task];
}

export function pipelineTaskDescription(task: ModelPipelineTask): string {
  return uiText(`models.tasks.desc.${task}` as Parameters<typeof uiText>[0]);
}

export function modelPipelineTaskChips(model: ModelPipelineSubject): ModelPipelineTaskChip[] {
  return listDisplayPipelineTasks(model).map((task) => ({
    task,
    label: task,
    description: pipelineTaskDescription(task),
    tone: pipelineTaskTone(task),
  }));
}

export function formatModelPipelineSummary(model: ModelPipelineSubject, maxTasks = 2): string {
  const tasks = listDisplayPipelineTasks(model);
  if (tasks.length === 0 || (tasks.length === 1 && tasks[0] === 'text-generation')) return '';
  const shown = tasks.slice(0, maxTasks);
  const suffix = tasks.length > maxTasks ? ` +${tasks.length - maxTasks}` : '';
  return `[${shown.join(', ')}${suffix}]`;
}

export function modelSearchableCapabilitiesText(model: ModelListItem): string {
  const tasks = resolveModelPipelineTasks(model);
  const spacedTasks = tasks.map((task) => task.replaceAll('-', ' '));
  const capLabels = modelCapabilityChips(model).map((chip) => chip.label);
  return [...tasks, ...spacedTasks, ...capLabels].join(' ');
}

const CAPABILITY_CHIP_SPEC = new Map<ModelCapability, { labelKey: Parameters<typeof uiText>[0]; tone: ChipTone }>([
  ['text_generation', { labelKey: 'models.capabilities.chip.textGeneration', tone: 'default' }],
  ['decisions', { labelKey: 'models.capabilities.chip.decisions', tone: 'accent' }],
  ['embeddings', { labelKey: 'models.capabilities.chip.embeddings', tone: 'info' }],
  ['transcription', { labelKey: 'models.capabilities.chip.transcription', tone: 'ok' }],
  ['image_input', { labelKey: 'models.capabilities.chip.imageInput', tone: 'info' }],
  ['image_generation', { labelKey: 'models.capabilities.chip.imageGeneration', tone: 'accent' }],
  ['audio_input', { labelKey: 'models.capabilities.chip.audioInput', tone: 'info' }],
  ['audio_generation', { labelKey: 'models.capabilities.chip.audioGeneration', tone: 'accent' }],
  ['video_input', { labelKey: 'models.capabilities.chip.videoInput', tone: 'info' }],
  ['video_generation', { labelKey: 'models.capabilities.chip.videoGeneration', tone: 'accent' }],
  ['live', { labelKey: 'models.capabilities.chip.live', tone: 'accent' }],
]);

export function modelCapabilityChips(model: ModelListItem): ModelCapabilityChip[] {
  return listModelCapabilities(model).flatMap((capability) => {
    const spec = CAPABILITY_CHIP_SPEC.get(capability);
    return spec ? [{ capability, label: uiText(spec.labelKey), tone: spec.tone }] : [];
  });
}

export type ModelMetadataStatus = 'enriched' | 'partial' | 'pending';

/**
 * Human-friendly provider label, with OAuth subscription accounts (Copilot / OpenAI ChatGPT)
 * surfaced explicitly so their origin is clear in model lists. Centralized here so every
 * console surface (Models tab, agent editor, providers) renders the same names.
 */
const PROVIDER_LABELS: Record<string, string> = {
  'lilka-free': 'Lilka Free',
  'custom-models': 'Modelos personalizados',
  'whisper-local': 'Whisper Local',
  'local-onnx': 'Local (ONNX)',
  typesafe: 'TypeSafe (Jev System One)',
  opencode: 'OpenCode',
  'opencode-zen': 'OpenCode Zen',
  openrouter: 'OpenRouter',
  'kilo-gateway': 'Kilo Gateway',
  ovhcloud: 'OVHcloud AI',
  freeai: 'FreeAI',
  runcrate: 'Runcrate',
  vaaya: 'Vaaya',
  freeinference: 'FreeInference',
  kimchi: 'Kimchi API',
  poolside: 'Poolside API',
  zai: 'Z.AI (GLM)',
  gonka: 'Gonka Broker',
  cloudflare: 'Cloudflare Workers AI',
  zenmux: 'ZenMux',
  routeway: 'Routeway',
  anyrouter: 'AnyRouter',
  orcarouter: 'OrcaRouter',
  agnes: 'Agnes AI',
  'nvidia-nim': 'NVIDIA NIM',
  mistral: 'Mistral AI',
  cohere: 'Cohere',
  cerebras: 'Cerebras',
  sambanova: 'SambaNova',
  groq: 'Groq',
  azure: 'Azure',
  nebius: 'Nebius',
  crusoe: 'Crusoe',
  baseten: 'Baseten',
  deepinfra: 'DeepInfra',
  'google-vertex': 'Google Vertex',
  parasail: 'Parasail',
  scaleway: 'Scaleway',
  together: 'Together AI',
  novita: 'Novita',
  bedrock: 'Amazon Bedrock',
  coreweave: 'CoreWeave',
};

export function providerDisplayName(providerName?: string | null): string {
  if (!providerName) return uiText('console.no.provider.906591');
  if (providerName === 'openai-account') return uiText('components.openai.chatgpt.subscription.2790d5');
  if (providerName === 'github-copilot-account') return uiText('components.github.copilot.subscription.f3b1a2');
  return PROVIDER_LABELS[providerName] ?? providerName;
}

/** True when the model is provided by an OAuth subscription account (Copilot / OpenAI ChatGPT). */
export function isSubscriptionModel(model: ModelListItem): boolean {
  return model.provider?.billingMode === 'subscription';
}

const EXPERIMENTAL_PATTERN = /(?:^|[/_-])(?:exp(?:erimental)?|preview|beta|alpha|nightly|unstable|test|canary|dev|internal)(?:$|[/_-])/i;

export function modelMetadataStatus(model: ModelListItem): ModelMetadataStatus {
  if (model.openRouterId) return 'enriched';
  if (model.contextWindow && model.contextWindow > 0) return 'partial';
  return 'pending';
}

export function modelMetadataBadge(status: ModelMetadataStatus): {
  label: string;
  tone: ChipTone;
} {
  switch (status) {
    case 'enriched':
      return { label: uiText('components.synced.21d92e'), tone: 'ok' };
    case 'partial':
      return { label: 'Manual', tone: 'info' };
    default:
      return {
        label: uiText('components.pending.metadata.047d55'),
        tone: 'default',
      };
  }
}

export function formatContextWindow(contextWindow?: number | null): string | null {
  if (!contextWindow || contextWindow <= 0) return null;
  return `${new Intl.NumberFormat(UI_LOCALE).format(contextWindow)} tokens`;
}

export function isExperimentalModelName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  return EXPERIMENTAL_PATTERN.test(normalized);
}

export type ModelDisplayBucket = 'ready' | 'pendingMetadata' | 'experimental';

export function modelDisplayBucket(model: ModelListItem): ModelDisplayBucket {
  if (isExperimentalModelName(model.name)) return 'experimental';
  if (modelMetadataStatus(model) === 'pending') return 'pendingMetadata';
  return 'ready';
}

export function groupModelsWithinProvider(models: ModelListItem[]): Array<{
  bucket: ModelDisplayBucket;
  label: string;
  models: ModelListItem[];
}> {
  const buckets: Record<ModelDisplayBucket, ModelListItem[]> = {
    ready: [],
    pendingMetadata: [],
    experimental: [],
  };

  for (const model of models) {
    buckets[modelDisplayBucket(model)].push(model);
  }

  const sections: Array<{
    bucket: ModelDisplayBucket;
    label: string;
    models: ModelListItem[];
  }> = [];

  if (buckets.ready.length > 0) {
    sections.push({
      bucket: 'ready',
      label: uiText('console.with.metadata.968fe3'),
      models: buckets.ready,
    });
  }
  if (buckets.pendingMetadata.length > 0) {
    sections.push({
      bucket: 'pendingMetadata',
      label: uiText('components.pending.metadata.047d55'),
      models: buckets.pendingMetadata,
    });
  }
  if (buckets.experimental.length > 0) {
    sections.push({
      bucket: 'experimental',
      label: uiText('components.experimental.09cc1d'),
      models: buckets.experimental,
    });
  }

  return sections;
}

export function countPendingMetadata(models: ModelListItem[]): number {
  return models.filter((model) => modelMetadataStatus(model) === 'pending' && !isExperimentalModelName(model.name)).length;
}

export function formatSyncSummary(synced: number, failedCount: number): string {
  if (failedCount > 0) {
    return uiText('console.provider.s.synced.failed.7cdda5', {
      value0: synced,
      value1: failedCount,
    });
  }
  return uiText('console.provider.s.synced.f7de18', { value0: synced });
}

export function formatLastSyncLabel(syncedAt: Date): string {
  return uiText('console.last.sync.798bec', {
    value0: syncedAt.toLocaleString(UI_LOCALE, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  });
}
