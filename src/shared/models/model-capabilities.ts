export const MODEL_INTERACTION_KINDS = ['generative', 'choice', 'embedding', 'transcription', 'media'] as const;
export type ModelInteractionKind = (typeof MODEL_INTERACTION_KINDS)[number];

export const MODEL_INPUT_MODALITIES = ['text', 'image', 'audio', 'video', 'file'] as const;
export type ModelInputModality = (typeof MODEL_INPUT_MODALITIES)[number];

export const MODEL_OUTPUT_MODALITIES = [
  'text',
  'image',
  'audio',
  'video',
  'embedding',
  'transcription',
  'decision:choice',
  'decision:noul',
  'decision:score',
] as const;
export type ModelOutputModality = (typeof MODEL_OUTPUT_MODALITIES)[number];

export const MODEL_CAPABILITIES = [
  'text_generation',
  'decisions',
  'embeddings',
  'transcription',
  'image_input',
  'image_generation',
  'audio_input',
  'audio_generation',
  'video_input',
  'video_generation',
  'live',
] as const;
export type ModelCapability = (typeof MODEL_CAPABILITIES)[number];

export type ModelCatalogCategory = 'text' | 'image' | 'audio' | 'video' | 'transcription' | 'decisions' | 'embeddings';
export type MediaDirectionFilter = 'all' | 'input' | 'generation';

export interface ModelCapabilitySubject {
  readonly interactionKind?: string | null;
  readonly inputModalities?: readonly string[] | null;
  readonly outputModalities?: readonly string[] | null;
  readonly pipelineTag?: string | null;
  readonly name?: string | null;
}

const KNOWN_INPUT_SET = new Set<string>(MODEL_INPUT_MODALITIES);
const KNOWN_OUTPUT_SET = new Set<string>(MODEL_OUTPUT_MODALITIES);

export function normalizeModalityList(values?: readonly string[] | null): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const normalized = raw.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

export function isKnownInputModality(value: string): value is ModelInputModality {
  return KNOWN_INPUT_SET.has(value);
}

export function isKnownOutputModality(value: string): value is ModelOutputModality {
  return KNOWN_OUTPUT_SET.has(value);
}

const INPUT_CAPABILITY_PAIRS: readonly (readonly [string, ModelCapability])[] = [
  ['image', 'image_input'],
  ['audio', 'audio_input'],
  ['video', 'video_input'],
];

const OUTPUT_CAPABILITY_PAIRS: readonly (readonly [string, ModelCapability])[] = [
  ['image', 'image_generation'],
  ['audio', 'audio_generation'],
  ['video', 'video_generation'],
];

const NON_TEXT_OUTPUT_MODALITIES = ['image', 'audio', 'video', 'embedding'] as const;

const LIVE_MODEL_NAME_PATTERN =
  /(?:^|[/_-])(?:gemini[-_]?[\d.]*[-_]?live|gemini.*[-_]live(?:$|[/_.-])|gpt(?:[-_]?4o[-_]?(?:mini[-_]?)?)?[-_]?realtime|qwen[\d.]*[-_]?omni|gemini.*native[-_]?audio)/i;

function normalizeSimplePipelineTag(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replaceAll('_', '-').replace(/\s+/g, '-');
}

function addModalityCapabilities(caps: Set<ModelCapability>, modalities: ReadonlySet<string>, pairs: readonly (readonly [string, ModelCapability])[]): void {
  for (const [modality, capability] of pairs) {
    if (modalities.has(modality)) caps.add(capability);
  }
}

function hasDedicatedNonTextOutputs(outputs: ReadonlySet<string>, hasDecisionOutput: boolean): boolean {
  if (outputs.size === 0 || outputs.has('text')) return false;
  return hasDecisionOutput || NON_TEXT_OUTPUT_MODALITIES.some((modality) => outputs.has(modality));
}

export function isBatchOnlyModelName(name?: string | null): boolean {
  return typeof name === 'string' && /:batch$/i.test(name.trim());
}

function supportsLiveCapability(model: ModelCapabilitySubject, caps: ReadonlySet<ModelCapability>, kind: string): boolean {
  if (kind !== 'generative' || isBatchOnlyModelName(model.name)) return false;
  if (normalizeSimplePipelineTag(model.pipelineTag) === 'any-to-any') return true;
  if (caps.has('audio_input') && caps.has('audio_generation') && (caps.has('image_input') || caps.has('video_input'))) return true;
  return typeof model.name === 'string' && LIVE_MODEL_NAME_PATTERN.test(model.name);
}

function addInteractionCapabilities(caps: Set<ModelCapability>, kind: string, outputs: ReadonlySet<string>, hasDecisionOutput: boolean): void {
  if (kind === 'choice' || hasDecisionOutput) caps.add('decisions');
  if (kind === 'embedding' || outputs.has('embedding')) caps.add('embeddings');
  if (kind === 'transcription' || outputs.has('transcription')) {
    caps.add('transcription');
    caps.add('audio_input');
  }
}

/**
 * Resolves the complete, non-exclusive set of capabilities supported by a model.
 * A single model may appear across multiple categories (e.g. text + image generation,
 * or audio input + image input + text generation).
 */
export function resolveModelCapabilities(model: ModelCapabilitySubject): ReadonlySet<ModelCapability> {
  const caps = new Set<ModelCapability>();
  const kind = model.interactionKind ?? 'generative';
  const inputs = new Set(normalizeModalityList(model.inputModalities));
  const outputs = new Set(normalizeModalityList(model.outputModalities));
  const hasDecisionOutput = [...outputs].some((value) => value.startsWith('decision:'));

  addInteractionCapabilities(caps, kind, outputs, hasDecisionOutput);
  if (kind !== 'choice' && kind !== 'embedding') {
    addModalityCapabilities(caps, inputs, INPUT_CAPABILITY_PAIRS);
  }
  addModalityCapabilities(caps, outputs, OUTPUT_CAPABILITY_PAIRS);

  const supportsText = kind === 'generative' && !hasDedicatedNonTextOutputs(outputs, hasDecisionOutput);
  if (supportsText) caps.add('text_generation');
  if (supportsLiveCapability(model, caps, kind)) caps.add('live');

  return caps;
}

export function listModelCapabilities(model: ModelCapabilitySubject): ModelCapability[] {
  const set = resolveModelCapabilities(model);
  return MODEL_CAPABILITIES.filter((capability) => set.has(capability));
}

export function modelHasCapability(model: ModelCapabilitySubject, capability: ModelCapability): boolean {
  return resolveModelCapabilities(model).has(capability);
}

export function modelSupportsTextChat(model: ModelCapabilitySubject): boolean {
  return modelHasCapability(model, 'text_generation');
}

const SINGLE_CAPABILITY_CATEGORIES: Partial<Record<ModelCatalogCategory, ModelCapability>> = {
  text: 'text_generation',
  decisions: 'decisions',
  embeddings: 'embeddings',
  transcription: 'transcription',
};

const MEDIA_DIRECTION_CAPABILITIES: Record<'image' | 'audio' | 'video', readonly [ModelCapability, ModelCapability]> = {
  image: ['image_input', 'image_generation'],
  audio: ['audio_input', 'audio_generation'],
  video: ['video_input', 'video_generation'],
};

export function modelMatchesCatalogCategory(model: ModelCapabilitySubject, category: ModelCatalogCategory, direction: MediaDirectionFilter = 'all'): boolean {
  const caps = resolveModelCapabilities(model);
  const directCapability = SINGLE_CAPABILITY_CATEGORIES[category];
  if (directCapability) return caps.has(directCapability);

  const [inputCap, outputCap] = MEDIA_DIRECTION_CAPABILITIES[category as 'image' | 'audio' | 'video'];
  if (direction === 'input') return caps.has(inputCap);
  if (direction === 'generation') return caps.has(outputCap);
  return caps.has(inputCap) || caps.has(outputCap);
}

/**
 * Derives the canonical interactionKind when the user manually configures modalities.
 */
export function inferInteractionKindFromModalities(
  inputModalities: readonly string[],
  outputModalities: readonly string[],
  fallback: ModelInteractionKind = 'generative',
): ModelInteractionKind {
  const outputs = new Set(normalizeModalityList(outputModalities));
  if ([...outputs].some((value) => value.startsWith('decision:'))) {
    return 'choice';
  }
  if (outputs.has('embedding') && !outputs.has('text')) {
    return 'embedding';
  }
  if (outputs.has('transcription') && !outputs.has('text')) {
    return 'transcription';
  }
  if (outputs.has('text')) {
    return 'generative';
  }
  if (outputs.has('image') || outputs.has('audio') || outputs.has('video')) {
    return 'media';
  }
  const inputs = new Set(normalizeModalityList(inputModalities));
  if (inputs.has('audio') && inputs.size === 1 && fallback === 'transcription') {
    return 'transcription';
  }
  return fallback;
}
