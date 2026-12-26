import type { CapabilityModelSlot } from './capability-defaults.schema';
import {
  type ModelCapability,
  type ModelCapabilitySubject,
  type ModelInteractionKind,
  normalizeModalityList,
  resolveModelCapabilities,
} from './model-capabilities';

export const MODEL_PIPELINE_TASKS = [
  'text-generation',
  'image-text-to-text',
  'image-to-text',
  'audio-text-to-text',
  'video-text-to-text',
  'any-to-any',
  'text-to-image',
  'image-to-image',
  'text-to-speech',
  'text-to-audio',
  'automatic-speech-recognition',
  'text-to-video',
  'image-to-video',
  'feature-extraction',
  'closed-decision',
] as const;

export type ModelPipelineTask = (typeof MODEL_PIPELINE_TASKS)[number];

export interface ModelPipelineSubject extends ModelCapabilitySubject {
  readonly pipelineTag?: string | null;
  readonly name?: string | null;
}

export interface HfPipelineTagProfile {
  readonly pipelineTag: ModelPipelineTask;
  readonly interactionKind: ModelInteractionKind;
  readonly inputModalities: string[];
  readonly outputModalities: string[];
  readonly supportsTools: boolean;
  readonly supportsStreaming: boolean;
}

export interface ModelPipelineTaskPreset {
  readonly task: ModelPipelineTask;
  readonly interactionKind: ModelInteractionKind;
  readonly inputModalities: readonly string[];
  readonly outputModalities: readonly string[];
}

export interface ToolCapabilityRequirement {
  readonly slug: string;
  readonly packSlug: string;
  readonly slot: CapabilityModelSlot;
  readonly requiredCapability: ModelCapability;
  readonly pipelineTasks: readonly ModelPipelineTask[];
  readonly supportsActiveModelFallback?: boolean;
}

const GENERAL_AUDIO_GEN_PATTERN =
  /(?:^|[/_-])(?:musicgen|audiogen|stable[-_]?audio|lyria|riffusion|ace[-_]?step|mmaudio|bark|audio[-_]?ldm|eleven[-_]?sfx|sound[-_]?effects)(?:$|[/_.-])/i;

const IMAGE_TO_TEXT_DEDICATED_PATTERN = /(?:^|[/_-])(?:blip|florence|trocr|donut|kosmos|git[-_](?:base|large)|nougat|pix2struct|olmocr|dots\.ocr)(?:$|[/_.-])/i;

const HF_TAG_SYNONYMS: Readonly<Record<string, ModelPipelineTask>> = {
  'text-generation': 'text-generation',
  'text2text-generation': 'text-generation',
  conversational: 'text-generation',
  'image-text-to-text': 'image-text-to-text',
  'visual-question-answering': 'image-text-to-text',
  'document-question-answering': 'image-text-to-text',
  'image-to-text': 'image-to-text',
  'audio-text-to-text': 'audio-text-to-text',
  'video-text-to-text': 'video-text-to-text',
  'any-to-any': 'any-to-any',
  'text-to-image': 'text-to-image',
  'image-to-image': 'image-to-image',
  'text-to-speech': 'text-to-speech',
  'text-to-audio': 'text-to-audio',
  'audio-to-audio': 'text-to-audio',
  'automatic-speech-recognition': 'automatic-speech-recognition',
  'text-to-video': 'text-to-video',
  'image-to-video': 'image-to-video',
  'feature-extraction': 'feature-extraction',
  'sentence-similarity': 'feature-extraction',
  'closed-decision': 'closed-decision',
};

export function normalizePipelineTag(raw?: string | null): ModelPipelineTask | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase().replaceAll('_', '-').replace(/\s+/g, '-');
  if (!normalized) return null;
  return HF_TAG_SYNONYMS[normalized] ?? null;
}

const PROFILE_BY_TASK: Record<ModelPipelineTask, Omit<HfPipelineTagProfile, 'pipelineTag'>> = {
  'text-generation': {
    interactionKind: 'generative',
    inputModalities: ['text'],
    outputModalities: ['text'],
    supportsTools: true,
    supportsStreaming: true,
  },
  'image-text-to-text': {
    interactionKind: 'generative',
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    supportsTools: true,
    supportsStreaming: true,
  },
  'image-to-text': {
    interactionKind: 'generative',
    inputModalities: ['image'],
    outputModalities: ['text'],
    supportsTools: false,
    supportsStreaming: true,
  },
  'audio-text-to-text': {
    interactionKind: 'generative',
    inputModalities: ['text', 'audio'],
    outputModalities: ['text'],
    supportsTools: true,
    supportsStreaming: true,
  },
  'video-text-to-text': {
    interactionKind: 'generative',
    inputModalities: ['text', 'video'],
    outputModalities: ['text'],
    supportsTools: true,
    supportsStreaming: true,
  },
  'any-to-any': {
    interactionKind: 'generative',
    inputModalities: ['text', 'image', 'audio', 'video'],
    outputModalities: ['text', 'audio'],
    supportsTools: true,
    supportsStreaming: true,
  },
  'text-to-image': {
    interactionKind: 'media',
    inputModalities: ['text'],
    outputModalities: ['image'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'image-to-image': {
    interactionKind: 'media',
    inputModalities: ['text', 'image'],
    outputModalities: ['image'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'text-to-speech': {
    interactionKind: 'media',
    inputModalities: ['text'],
    outputModalities: ['audio'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'text-to-audio': {
    interactionKind: 'media',
    inputModalities: ['text'],
    outputModalities: ['audio'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'automatic-speech-recognition': {
    interactionKind: 'transcription',
    inputModalities: ['audio'],
    outputModalities: ['text', 'transcription'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'text-to-video': {
    interactionKind: 'media',
    inputModalities: ['text'],
    outputModalities: ['video'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'image-to-video': {
    interactionKind: 'media',
    inputModalities: ['text', 'image'],
    outputModalities: ['video'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'feature-extraction': {
    interactionKind: 'embedding',
    inputModalities: ['text'],
    outputModalities: ['embedding'],
    supportsTools: false,
    supportsStreaming: false,
  },
  'closed-decision': {
    interactionKind: 'choice',
    inputModalities: ['text'],
    outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
    supportsTools: false,
    supportsStreaming: false,
  },
};

export function hfPipelineTagToProfile(rawTag: string): HfPipelineTagProfile | null {
  const canonical = normalizePipelineTag(rawTag);
  if (!canonical) return null;
  const spec = PROFILE_BY_TASK[canonical];
  return {
    pipelineTag: canonical,
    interactionKind: spec.interactionKind,
    inputModalities: [...spec.inputModalities],
    outputModalities: [...spec.outputModalities],
    supportsTools: spec.supportsTools,
    supportsStreaming: spec.supportsStreaming,
  };
}

export const MODEL_PIPELINE_TASK_PRESETS: readonly ModelPipelineTaskPreset[] = MODEL_PIPELINE_TASKS.map((task) => {
  const spec = PROFILE_BY_TASK[task];
  return {
    task,
    interactionKind: spec.interactionKind,
    inputModalities: spec.inputModalities,
    outputModalities: spec.outputModalities,
  };
});

function isGeneralAudioModel(model: ModelPipelineSubject, explicitTag: ModelPipelineTask | null): boolean {
  if (explicitTag === 'text-to-audio') return true;
  if (explicitTag === 'text-to-speech') return false;
  return Boolean(model.name && GENERAL_AUDIO_GEN_PATTERN.test(model.name));
}

function isDedicatedImageToTextModel(model: ModelPipelineSubject, explicitTag: ModelPipelineTask | null, inputs: ReadonlySet<string>): boolean {
  if (explicitTag === 'image-to-text') return true;
  if (inputs.has('image') && !inputs.has('text')) return true;
  return Boolean(model.name && IMAGE_TO_TEXT_DEDICATED_PATTERN.test(model.name));
}

function isOmnimodalTextModel(caps: ReadonlySet<ModelCapability>, explicitTag: ModelPipelineTask | null): boolean {
  if (explicitTag === 'any-to-any' || caps.has('live')) return true;
  const inputMediaCount = Number(caps.has('image_input')) + Number(caps.has('audio_input')) + Number(caps.has('video_input'));
  if (inputMediaCount >= 3) return true;
  const hasHybridMediaOutput = caps.has('image_generation') || caps.has('audio_generation') || caps.has('video_generation');
  return hasHybridMediaOutput && inputMediaCount >= 1;
}

function addImageInputTasks(
  tasks: Set<ModelPipelineTask>,
  inputs: ReadonlySet<string>,
  model: ModelPipelineSubject,
  explicitTag: ModelPipelineTask | null,
): void {
  tasks.add('image-to-text');
  if (!isDedicatedImageToTextModel(model, explicitTag, inputs)) {
    tasks.add('image-text-to-text');
  }
}

function includesBaseTextGeneration(caps: ReadonlySet<ModelCapability>, inputs: ReadonlySet<string>): boolean {
  if (inputs.has('text') || inputs.size === 0) return true;
  return !caps.has('image_input') && !caps.has('audio_input') && !caps.has('video_input');
}

function resolveTextOutputTasks(
  tasks: Set<ModelPipelineTask>,
  caps: ReadonlySet<ModelCapability>,
  inputs: ReadonlySet<string>,
  model: ModelPipelineSubject,
  explicitTag: ModelPipelineTask | null,
): void {
  if (!caps.has('text_generation')) return;
  if (caps.has('image_input')) addImageInputTasks(tasks, inputs, model, explicitTag);
  if (caps.has('audio_input')) tasks.add('audio-text-to-text');
  if (caps.has('video_input')) tasks.add('video-text-to-text');
  if (isOmnimodalTextModel(caps, explicitTag)) tasks.add('any-to-any');
  if (includesBaseTextGeneration(caps, inputs)) tasks.add('text-generation');
}

function addDirectionalMediaTasks(
  tasks: Set<ModelPipelineTask>,
  inputs: ReadonlySet<string>,
  explicitTag: ModelPipelineTask | null,
  textTask: ModelPipelineTask,
  imageTask: ModelPipelineTask,
): void {
  if (inputs.has('text') || inputs.size === 0 || explicitTag === textTask) tasks.add(textTask);
  if (inputs.has('image') || explicitTag === imageTask) tasks.add(imageTask);
}

function resolveMediaOutputTasks(
  tasks: Set<ModelPipelineTask>,
  caps: ReadonlySet<ModelCapability>,
  inputs: ReadonlySet<string>,
  model: ModelPipelineSubject,
  explicitTag: ModelPipelineTask | null,
): void {
  if (caps.has('image_generation')) addDirectionalMediaTasks(tasks, inputs, explicitTag, 'text-to-image', 'image-to-image');
  if (caps.has('audio_generation')) tasks.add(isGeneralAudioModel(model, explicitTag) ? 'text-to-audio' : 'text-to-speech');
  if (caps.has('video_generation')) addDirectionalMediaTasks(tasks, inputs, explicitTag, 'text-to-video', 'image-to-video');
}

/**
 * Resolves the complete set of canonical Hugging Face style pipeline tasks
 * supported by a model, derived deterministically from modalities, interactionKind,
 * and optional upstream `pipelineTag`.
 */
export function resolveModelPipelineTasks(model: ModelPipelineSubject): ModelPipelineTask[] {
  const tasks = new Set<ModelPipelineTask>();
  const caps = resolveModelCapabilities(model);
  const inputs = new Set(normalizeModalityList(model.inputModalities));
  const explicitTag = normalizePipelineTag(model.pipelineTag);

  if (caps.has('decisions')) tasks.add('closed-decision');
  if (caps.has('embeddings')) tasks.add('feature-extraction');
  if (caps.has('transcription')) tasks.add('automatic-speech-recognition');

  resolveTextOutputTasks(tasks, caps, inputs, model, explicitTag);
  resolveMediaOutputTasks(tasks, caps, inputs, model, explicitTag);

  if (explicitTag && tasks.size === 0) {
    tasks.add(explicitTag);
  }

  return MODEL_PIPELINE_TASKS.filter((task) => tasks.has(task));
}

const SPECIFIC_TEXT_INPUT_TASKS: readonly ModelPipelineTask[] = [
  'any-to-any',
  'image-text-to-text',
  'image-to-text',
  'audio-text-to-text',
  'video-text-to-text',
];

const TASK_DISPLAY_PRIORITY: Record<ModelPipelineTask, number> = {
  'any-to-any': 0,
  'closed-decision': 1,
  'feature-extraction': 1,
  'automatic-speech-recognition': 1,
  'text-to-image': 2,
  'image-to-image': 2,
  'text-to-speech': 2,
  'text-to-audio': 2,
  'text-to-video': 2,
  'image-to-video': 2,
  'image-text-to-text': 3,
  'image-to-text': 3,
  'audio-text-to-text': 3,
  'video-text-to-text': 3,
  'text-generation': 4,
};

/**
 * Returns a concise, prioritized list of pipeline tasks suited for compact UI chips.
 * - Omits redundant `text-generation` when a more specific multimodal text task is present.
 * - Omits redundant `image-to-text` when `image-text-to-text` is already displayed.
 */
export function listDisplayPipelineTasks(model: ModelPipelineSubject): ModelPipelineTask[] {
  const all = resolveModelPipelineTasks(model);
  const set = new Set(all);
  const hasSpecificTextTask = SPECIFIC_TEXT_INPUT_TASKS.some((task) => set.has(task));

  return all
    .filter((task) => !(task === 'text-generation' && hasSpecificTextTask) && !(task === 'image-to-text' && set.has('image-text-to-text')))
    .sort((left, right) => TASK_DISPLAY_PRIORITY[left] - TASK_DISPLAY_PRIORITY[right]);
}

export function modelMatchesPipelineTask(model: ModelPipelineSubject, task: ModelPipelineTask): boolean {
  return resolveModelPipelineTasks(model).includes(task);
}

export const SLOT_PIPELINE_TASKS: Record<CapabilityModelSlot, readonly ModelPipelineTask[]> = {
  decisions: ['closed-decision'],
  embeddings: ['feature-extraction'],
  transcription: ['automatic-speech-recognition'],
  transcriptCleanup: ['text-generation'],
  imageGeneration: ['text-to-image', 'image-to-image'],
  imageInput: ['image-to-text', 'image-text-to-text'],
  audioGeneration: ['text-to-speech', 'text-to-audio'],
  audioInput: ['audio-text-to-text'],
  videoGeneration: ['text-to-video', 'image-to-video'],
  videoInput: ['video-text-to-text'],
  live: ['any-to-any'],
};

export const SLOT_PRIMARY_PACK: Record<CapabilityModelSlot, string> = {
  decisions: 'decisions',
  embeddings: 'semantic',
  transcription: 'ai',
  transcriptCleanup: 'ai',
  imageGeneration: 'media-image',
  imageInput: 'media-image',
  audioGeneration: 'media-audio',
  audioInput: 'media-audio',
  videoGeneration: 'media-video',
  videoInput: 'media-video',
  live: 'ai',
};

const TOOL_REQUIREMENTS_LIST: readonly ToolCapabilityRequirement[] = [
  {
    slug: 'generate_image',
    packSlug: 'media-image',
    slot: 'imageGeneration',
    requiredCapability: 'image_generation',
    pipelineTasks: ['text-to-image'],
  },
  {
    slug: 'edit_image',
    packSlug: 'media-image',
    slot: 'imageGeneration',
    requiredCapability: 'image_generation',
    pipelineTasks: ['image-to-image', 'text-to-image'],
  },
  {
    slug: 'analyze_image',
    packSlug: 'media-image',
    slot: 'imageInput',
    requiredCapability: 'image_input',
    pipelineTasks: ['image-text-to-text'],
    supportsActiveModelFallback: true,
  },
  {
    slug: 'describe_image',
    packSlug: 'media-image',
    slot: 'imageInput',
    requiredCapability: 'image_input',
    pipelineTasks: ['image-to-text', 'image-text-to-text'],
    supportsActiveModelFallback: true,
  },
  {
    slug: 'compare_images',
    packSlug: 'media-image',
    slot: 'imageInput',
    requiredCapability: 'image_input',
    pipelineTasks: ['image-text-to-text'],
    supportsActiveModelFallback: true,
  },
  {
    slug: 'generate_speech',
    packSlug: 'media-audio',
    slot: 'audioGeneration',
    requiredCapability: 'audio_generation',
    pipelineTasks: ['text-to-speech'],
  },
  {
    slug: 'generate_audio',
    packSlug: 'media-audio',
    slot: 'audioGeneration',
    requiredCapability: 'audio_generation',
    pipelineTasks: ['text-to-audio'],
  },
  {
    slug: 'analyze_audio',
    packSlug: 'media-audio',
    slot: 'audioInput',
    requiredCapability: 'audio_input',
    pipelineTasks: ['audio-text-to-text'],
    supportsActiveModelFallback: true,
  },
  {
    slug: 'transcribe_audio',
    packSlug: 'ai',
    slot: 'transcription',
    requiredCapability: 'transcription',
    pipelineTasks: ['automatic-speech-recognition'],
  },
  {
    slug: 'transcribe_video',
    packSlug: 'ai',
    slot: 'transcription',
    requiredCapability: 'transcription',
    pipelineTasks: ['automatic-speech-recognition'],
  },
  {
    slug: 'generate_video',
    packSlug: 'media-video',
    slot: 'videoGeneration',
    requiredCapability: 'video_generation',
    pipelineTasks: ['text-to-video', 'image-to-video'],
  },
  {
    slug: 'analyze_video',
    packSlug: 'media-video',
    slot: 'videoInput',
    requiredCapability: 'video_input',
    pipelineTasks: ['video-text-to-text'],
    supportsActiveModelFallback: true,
  },
  {
    slug: 'embed_text',
    packSlug: 'semantic',
    slot: 'embeddings',
    requiredCapability: 'embeddings',
    pipelineTasks: ['feature-extraction'],
  },
  {
    slug: 'semantic_rank',
    packSlug: 'semantic',
    slot: 'embeddings',
    requiredCapability: 'embeddings',
    pipelineTasks: ['feature-extraction'],
  },
  {
    slug: 'decide_predicate',
    packSlug: 'decisions',
    slot: 'decisions',
    requiredCapability: 'decisions',
    pipelineTasks: ['closed-decision'],
  },
  {
    slug: 'decide_choice',
    packSlug: 'decisions',
    slot: 'decisions',
    requiredCapability: 'decisions',
    pipelineTasks: ['closed-decision'],
  },
  {
    slug: 'decide_score',
    packSlug: 'decisions',
    slot: 'decisions',
    requiredCapability: 'decisions',
    pipelineTasks: ['closed-decision'],
  },
  {
    slug: 'decide_batch_rank',
    packSlug: 'decisions',
    slot: 'decisions',
    requiredCapability: 'decisions',
    pipelineTasks: ['closed-decision'],
  },
];

export const TOOL_CAPABILITY_REQUIREMENTS: Readonly<Record<string, ToolCapabilityRequirement>> = Object.fromEntries(
  TOOL_REQUIREMENTS_LIST.map((entry) => [entry.slug, entry]),
);

export function listSlotRelatedTools(slot: CapabilityModelSlot): readonly ToolCapabilityRequirement[] {
  return TOOL_REQUIREMENTS_LIST.filter((entry) => entry.slot === slot);
}

const AUTO_EXPOSE_AGENT_SLOT_MAP: Readonly<Record<string, CapabilityModelSlot>> = {
  image: 'imageGeneration',
  vision: 'imageInput',
  audio: 'audioGeneration',
  audioInput: 'audioInput',
  video: 'videoGeneration',
  videoInput: 'videoInput',
  transcription: 'transcription',
  embeddings: 'embeddings',
};

const WRITE_CAPABILITY_SLOTS = new Set<CapabilityModelSlot>(['imageGeneration', 'audioGeneration', 'videoGeneration']);

export interface AutoExposedCapabilityToolsOptions {
  readonly readOnlyOnly?: boolean;
  readonly deniedTools?: ReadonlySet<string>;
  readonly deniedPacks?: ReadonlySet<string>;
}

export interface AutoExposedCapabilityToolsResult {
  readonly toolNames: string[];
  readonly activePacks: string[];
}

function isEnabledSlotRef(rawRef: string | null | undefined): boolean {
  const trimmed = typeof rawRef === 'string' ? rawRef.trim() : '';
  return trimmed.length > 0 && trimmed !== 'disabled';
}

function appendUnique(target: string[], seen: Set<string>, value: string): void {
  if (seen.has(value)) return;
  seen.add(value);
  target.push(value);
}

function collectEligibleSlotTools(
  slot: CapabilityModelSlot,
  options: AutoExposedCapabilityToolsOptions,
  toolNames: string[],
  seenTools: Set<string>,
  activePacks: string[],
  seenPacks: Set<string>,
): void {
  for (const requirement of listSlotRelatedTools(slot)) {
    if (options.deniedPacks?.has(requirement.packSlug) || options.deniedTools?.has(requirement.slug)) continue;
    appendUnique(toolNames, seenTools, requirement.slug);
    appendUnique(activePacks, seenPacks, requirement.packSlug);
  }
}

export function resolveAutoExposedCapabilityTools(
  capabilityModels: Readonly<Record<string, string | null | undefined>> | null | undefined,
  options: AutoExposedCapabilityToolsOptions = {},
): AutoExposedCapabilityToolsResult {
  if (!capabilityModels) return { toolNames: [], activePacks: [] };
  const toolNames: string[] = [];
  const seenTools = new Set<string>();
  const activePacks: string[] = [];
  const seenPacks = new Set<string>();

  for (const [agentKey, slot] of Object.entries(AUTO_EXPOSE_AGENT_SLOT_MAP)) {
    if (!isEnabledSlotRef(capabilityModels[agentKey])) continue;
    if (options.readOnlyOnly && WRITE_CAPABILITY_SLOTS.has(slot)) continue;
    collectEligibleSlotTools(slot, options, toolNames, seenTools, activePacks, seenPacks);
  }

  return { toolNames, activePacks };
}
