import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { MODEL_INTERACTION_KINDS, type ModelInteractionKind, modelSupportsTextChat, normalizeModalityList } from '@/shared/models/model-capabilities';
import type { ModelPipelineTask } from '@/shared/models/model-pipeline-tasks';
import { isJevFamily, JEV_OUTPUT_MODALITIES } from './jev-family';

export { MODEL_INTERACTION_KINDS, type ModelInteractionKind };

export interface InferredModelProfile {
  readonly interactionKind: ModelInteractionKind;
  readonly inputModalities: string[];
  readonly outputModalities: string[];
  readonly pipelineTag?: ModelPipelineTask;
  readonly supportsTools: boolean;
  readonly supportsStreaming: boolean;
}

const TRANSCRIPTION_MODEL_PATTERNS = [
  /(?:^|[/_-])whisper(?:$|[/_.-])/i,
  /(?:^|[/_-])transcribe(?:$|[/_.-])/i,
  /(?:^|[/_-])stt(?:$|[/_.-])/i,
  /(?:^|[/_-])speech[-_]?to[-_]?text(?:$|[/_.-])/i,
  /(?:^|[/_-])canary[-_](?:\d|1b|qwen)/i,
  /(?:^|[/_-])parakeet[-_](?:tdt|ctc|rnnt)/i,
  /(?:^|[/_-])voxtral(?:$|[/_.-])/i,
];

const EMBEDDING_MODEL_PATTERNS = [
  /(?:^|[/_-])embed(?:ding|dings|der)?(?:$|[/_.-])/i,
  /embed/i,
  /(?:^|[/_-])bge[-_](?:small|base|large|m3|reranker)/i,
  /(?:^|[/_-])e5[-_](?:small|base|large|mistral)/i,
  /(?:^|[/_-])all[-_]minilm/i,
  /(?:^|[/_-])voyage[-_](?:\d|code|finance|law|large|lite|multilingual)/i,
  /(?:^|[/_-])gte[-_](?:small|base|large|qwen)/i,
];

const VIDEO_GENERATION_PATTERNS = [
  /(?:^|[/_-])veo(?:$|[/_.-]|\d)/i,
  /(?:^|[/_-])sora(?:$|[/_.-]|\d)/i,
  /grok[-_]?imagine[-_]?video/i,
  /(?:^|[/_-])kling(?:$|[/_.-]|[-_]v?\d)/i,
  /(?:^|[/_-])wan[-_]?2\./i,
  /(?:^|[/_-])minimax\/video/i,
  /(?:^|[/_-])luma\/ray/i,
  /(?:^|[/_-])runway[-_]?gen/i,
  /(?:^|[/_-])hailuo/i,
  /(?:^|[/_-])seedance/i,
  /(?:^|[/_-])pixverse/i,
  /(?:^|[/_-])cogvideo/i,
];

const AUDIO_GENERATION_GENERAL_PATTERNS = [
  /(?:^|[/_-])musicgen(?:$|[/_.-])/i,
  /(?:^|[/_-])audiogen(?:$|[/_.-])/i,
  /(?:^|[/_-])stable[-_]?audio/i,
  /(?:^|[/_-])lyria(?:$|[/_.-])/i,
  /(?:^|[/_-])riffusion/i,
  /(?:^|[/_-])ace[-_]?step/i,
  /(?:^|[/_-])mmaudio/i,
  /(?:^|[/_-])bark(?:$|[/_.-])/i,
  /(?:^|[/_-])audio[-_]?ldm/i,
  /(?:^|[/_-])eleven[-_]?sfx/i,
];

const AUDIO_GENERATION_ONLY_PATTERNS = [
  /(?:^|[/_-])tts[-_]?\d/i,
  /(?:^|[/_-])tts(?:$|[/_.-])/i,
  /[-_]tts(?:$|[/_.-])/i,
  /(?:^|[/_-])kokoro(?:$|[/_.-])/i,
  /(?:^|[/_-])orpheus[-_]?tts/i,
  /(?:^|[/_-])chatterbox/i,
  /(?:^|[/_-])eleven[-_]?/i,
];

const IMAGE_TO_TEXT_DEDICATED_PATTERNS = [
  /(?:^|[/_-])blip(?:[-_]?\d)?(?:$|[/_.-])/i,
  /(?:^|[/_-])florence[-_]?\d/i,
  /(?:^|[/_-])trocr(?:$|[/_.-])/i,
  /(?:^|[/_-])donut(?:$|[/_.-])/i,
  /(?:^|[/_-])nougat(?:$|[/_.-])/i,
  /(?:^|[/_-])olmocr/i,
  /(?:^|[/_-])dots\.ocr/i,
];

const IMAGE_GENERATION_ONLY_PATTERNS = [
  /(?:^|[/_-])dall[-_]?e(?:$|[/_.-]|\d)/i,
  /(?:^|[/_-])gpt[-_]?image(?:$|[/_.-]|\d)/i,
  /(?:^|[/_-])imagen(?:$|[/_.-]|\d)/i,
  /(?:^|[/_-])flux(?:$|[/_.-]|\d)/i,
  /(?:^|[/_-])sdxl(?:$|[/_.-])/i,
  /(?:^|[/_-])stable[-_]?diffusion/i,
  /(?:^|[/_-])ideogram/i,
  /(?:^|[/_-])recraft/i,
  /grok[-_]?2[-_]?image/i,
  /grok[-_]?imagine[-_]?image/i,
  /(?:^|[/_-])playground[-_]?v\d/i,
  /(?:^|[/_-])seedream/i,
  /(?:^|[/_-])qwen[-_]?image/i,
  /(?:^|[/_-])hidream/i,
];

const IMAGE_EDIT_CAPABLE_PATTERNS = [
  /gpt[-_]?image/i,
  /flux[-_.]?(?:kontext|2|fill|redux)/i,
  /imagen[-_]?3.*capability/i,
  /dall[-_]?e[-_]?2/i,
  /seededit/i,
  /qwen[-_]?image[-_]?edit/i,
];

const HYBRID_TEXT_AND_IMAGE_GEN_PATTERNS = [/gemini.*image/i, /nano[-_]?banana/i];

const HYBRID_TEXT_AND_AUDIO_GEN_PATTERNS = [
  /gpt[-_]?4o[-_]?(?:mini[-_]?)?audio/i,
  /gpt(?:[-_]?4o[-_]?(?:mini[-_]?)?)?[-_]?realtime/i,
  /qwen[\d.]*[-_]?omni/i,
  /gemini.*native[-_]?audio/i,
  /(?:^|[/_-])gemini[-_]?[\d.]*[-_]?live/i,
  /(?:^|[/_-])gemini.*[-_]live(?:$|[/_.-])/i,
];

const OMNI_LIVE_INPUT_PATTERNS = [/omni/i, /(?:^|[/_-])gemini[-_]?[\d.]*[-_]?live/i, /(?:^|[/_-])gemini.*[-_]live(?:$|[/_.-])/i, /gemini.*native[-_]?audio/i];

const GEMINI_OMNI_INPUT_PATTERNS = [/(?:^|[/_-])gemini[-_]?(?:1\.5|2|2\.5|3)/i];

const VISION_INPUT_PATTERNS = [
  /(?:^|[/_-])gpt[-_]?(?:4o|4\.1|4\.5|5|4[-_]?turbo|4[-_]?vision)/i,
  /(?:^|[/_-])o(?:1|3|4)(?:$|[/_.-])/i,
  /(?:^|[/_-])claude[-_]?(?:3|4|sonnet|opus|haiku)/i,
  /(?:^|[/_-])grok[-_]?(?:2[-_]?vision|3|4)/i,
  /(?:^|[/_-])pixtral/i,
  /(?:^|[/_-])llava/i,
  /(?:^|[/_-])bakllava/i,
  /(?:^|[/_-])moondream/i,
  /(?:^|[/_-])minicpm[-_]?v/i,
  /(?:^|[/_-])qwen[\d.]*[-_]?vl/i,
  /(?:^|[/_-])llama[-_]?3\.2[-_]?.*vision/i,
  /(?:^|[/_-])llama[-_]?4/i,
  /(?:^|[/_-])gemma[-_]?3(?:$|[/:_.-])/i,
  /(?:^|[/_-])internvl/i,
  /(?:^|[/_-])kimi[-_]?vl/i,
];

function matchesAny(candidates: readonly string[], patterns: readonly RegExp[]): boolean {
  return candidates.some((candidate) => patterns.some((pattern) => pattern.test(candidate)));
}

type ProfileRule = {
  readonly matches: (candidates: readonly string[], provider: string) => boolean;
  readonly profile: (candidates: readonly string[]) => InferredModelProfile;
};

const NON_GENERATIVE_FLAGS = { supportsTools: false, supportsStreaming: false } as const;
const GENERATIVE_FLAGS = { supportsTools: true, supportsStreaming: true } as const;

const PROFILE_RULES: readonly ProfileRule[] = [
  {
    matches: (candidates, provider) =>
      provider === ProviderName.TYPESAFE ||
      isJevFamily(...candidates) ||
      (provider === ProviderName.LOCAL_ONNX && matchesAny(candidates, [/(?:^|[/_-])(?:m?deberta|mnli|xnli)(?:$|[/_.-])/i])),
    profile: () => ({ interactionKind: 'choice', inputModalities: ['text'], outputModalities: [...JEV_OUTPUT_MODALITIES], ...NON_GENERATIVE_FLAGS }),
  },
  {
    matches: (candidates, provider) => provider === ProviderName.WHISPER_LOCAL || matchesAny(candidates, TRANSCRIPTION_MODEL_PATTERNS),
    profile: () => ({ interactionKind: 'transcription', inputModalities: ['audio'], outputModalities: ['text', 'transcription'], ...NON_GENERATIVE_FLAGS }),
  },
  {
    matches: (candidates) => matchesAny(candidates, EMBEDDING_MODEL_PATTERNS),
    profile: () => ({ interactionKind: 'embedding', inputModalities: ['text'], outputModalities: ['embedding'], ...NON_GENERATIVE_FLAGS }),
  },
  {
    matches: (candidates) => matchesAny(candidates, VIDEO_GENERATION_PATTERNS),
    profile: () => ({ interactionKind: 'media', inputModalities: ['text', 'image'], outputModalities: ['video'], ...NON_GENERATIVE_FLAGS }),
  },
  {
    matches: (candidates) => matchesAny(candidates, HYBRID_TEXT_AND_IMAGE_GEN_PATTERNS),
    profile: () => ({ interactionKind: 'generative', inputModalities: ['text', 'image'], outputModalities: ['text', 'image'], ...GENERATIVE_FLAGS }),
  },
  {
    matches: (candidates) => matchesAny(candidates, HYBRID_TEXT_AND_AUDIO_GEN_PATTERNS),
    profile: (candidates) => {
      const isOmniInput = matchesAny(candidates, OMNI_LIVE_INPUT_PATTERNS);
      return {
        interactionKind: 'generative',
        inputModalities: isOmniInput ? ['text', 'image', 'audio', 'video'] : ['text', 'audio'],
        outputModalities: ['text', 'audio'],
        ...(isOmniInput ? { pipelineTag: 'any-to-any' as const } : {}),
        ...GENERATIVE_FLAGS,
      };
    },
  },
  {
    matches: (candidates) => matchesAny(candidates, AUDIO_GENERATION_GENERAL_PATTERNS),
    profile: () => ({
      interactionKind: 'media',
      inputModalities: ['text'],
      outputModalities: ['audio'],
      pipelineTag: 'text-to-audio',
      ...NON_GENERATIVE_FLAGS,
    }),
  },
  {
    matches: (candidates) => matchesAny(candidates, AUDIO_GENERATION_ONLY_PATTERNS),
    profile: () => ({
      interactionKind: 'media',
      inputModalities: ['text'],
      outputModalities: ['audio'],
      pipelineTag: 'text-to-speech',
      ...NON_GENERATIVE_FLAGS,
    }),
  },
  {
    matches: (candidates) => matchesAny(candidates, IMAGE_GENERATION_ONLY_PATTERNS),
    profile: (candidates) => {
      const editable = matchesAny(candidates, IMAGE_EDIT_CAPABLE_PATTERNS);
      return {
        interactionKind: 'media',
        inputModalities: editable ? ['text', 'image'] : ['text'],
        outputModalities: ['image'],
        pipelineTag: editable ? 'image-to-image' : 'text-to-image',
        ...NON_GENERATIVE_FLAGS,
      };
    },
  },
  {
    matches: (candidates) => matchesAny(candidates, IMAGE_TO_TEXT_DEDICATED_PATTERNS),
    profile: () => ({
      interactionKind: 'generative',
      inputModalities: ['image'],
      outputModalities: ['text'],
      pipelineTag: 'image-to-text',
      supportsTools: false,
      supportsStreaming: true,
    }),
  },
  {
    matches: (candidates) => matchesAny(candidates, GEMINI_OMNI_INPUT_PATTERNS),
    profile: () => ({
      interactionKind: 'generative',
      inputModalities: ['text', 'image', 'audio', 'video', 'file'],
      outputModalities: ['text'],
      ...GENERATIVE_FLAGS,
    }),
  },
  {
    matches: (candidates) => matchesAny(candidates, VISION_INPUT_PATTERNS),
    profile: () => ({ interactionKind: 'generative', inputModalities: ['text', 'image'], outputModalities: ['text'], ...GENERATIVE_FLAGS }),
  },
];

/**
 * Infers the canonical runtime kind AND initial input/output modalities for a
 * model identifier when provider metadata or OpenRouter architecture data is
 * absent or incomplete.
 */
export function classifyModelProfile(modelName: string, providerName?: string | null, openRouterId?: string | null): InferredModelProfile {
  const normalizedProvider = providerName?.trim().toLowerCase() ?? '';
  const candidates = [modelName, openRouterId].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  const matched = PROFILE_RULES.find((rule) => rule.matches(candidates, normalizedProvider));
  if (matched) return matched.profile(candidates);
  return { interactionKind: 'generative', inputModalities: ['text'], outputModalities: ['text'], ...GENERATIVE_FLAGS };
}

/**
 * Classifies a catalog model into one of Lilka's canonical runtime kinds:
 * - `choice`: System 1 closed-decision models (Jev / TypeSafe)
 * - `transcription`: Speech-to-text / audio transcription models (Whisper local & remote)
 * - `embedding`: Dense vector embedding models (Ollama / OpenAI-compatible)
 * - `media`: Dedicated media generation models (image / audio TTS / video without text chat)
 * - `generative`: General text/chat/reasoning & multimodal hybrid models
 */
export function classifyModelInteractionKind(modelName: string, providerName?: string | null, openRouterId?: string | null): ModelInteractionKind {
  return classifyModelProfile(modelName, providerName, openRouterId).interactionKind;
}

export function isGenerativeModelKind(kind?: string | null): boolean {
  return !kind || kind === 'generative';
}

export function isDedicatedMediaOutput(outputModalities?: readonly string[] | null): boolean {
  const outputs = new Set(normalizeModalityList(outputModalities));
  if (outputs.size === 0 || outputs.has('text')) return false;
  return outputs.has('image') || outputs.has('audio') || outputs.has('video');
}

export function supportsGenerativeTextModel(model: {
  interactionKind?: string | null;
  inputModalities?: readonly string[] | null;
  outputModalities?: readonly string[] | null;
}): boolean {
  return modelSupportsTextChat(model);
}
