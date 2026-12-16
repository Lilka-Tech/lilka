import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { isJevFamily } from './jev-family';

export const MODEL_INTERACTION_KINDS = ['generative', 'choice', 'embedding', 'transcription'] as const;
export type ModelInteractionKind = (typeof MODEL_INTERACTION_KINDS)[number];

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

/**
 * Classifies a catalog model into one of Lilka's four canonical runtime kinds:
 * - `choice`: System 1 closed-decision models (Jev / TypeSafe)
 * - `transcription`: Speech-to-text / audio transcription models (Whisper local & remote)
 * - `embedding`: Dense vector embedding models (Ollama / OpenAI-compatible)
 * - `generative`: General text/chat/reasoning generation models
 */
export function classifyModelInteractionKind(modelName: string, providerName?: string | null, openRouterId?: string | null): ModelInteractionKind {
  const normalizedProvider = providerName?.trim().toLowerCase() ?? '';
  if (normalizedProvider === ProviderName.TYPESAFE || isJevFamily(modelName, openRouterId)) {
    return 'choice';
  }
  if (normalizedProvider === ProviderName.WHISPER_LOCAL) {
    return 'transcription';
  }

  const candidates = [modelName, openRouterId].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  if (candidates.some((candidate) => TRANSCRIPTION_MODEL_PATTERNS.some((pattern) => pattern.test(candidate)))) {
    return 'transcription';
  }
  if (candidates.some((candidate) => EMBEDDING_MODEL_PATTERNS.some((pattern) => pattern.test(candidate)))) {
    return 'embedding';
  }
  return 'generative';
}

export function isGenerativeModelKind(kind?: string | null): boolean {
  return !kind || kind === 'generative';
}
