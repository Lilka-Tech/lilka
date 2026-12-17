import type { DotAgentsModelsConfig } from '@/shared/dotagents-sdk';
import type { ModelCapability } from '@/shared/models/model-capabilities';

export const DOTAGENTS_MODEL_SLOTS = [
  'model',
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
] as const;

export type DotAgentsModelSlot = (typeof DOTAGENTS_MODEL_SLOTS)[number];

export const DOTAGENTS_MODEL_SLOT_CAPABILITY: Record<DotAgentsModelSlot, { capability: ModelCapability; label: string }> = {
  model: { capability: 'text_generation', label: 'Modelo principal (ctx.model)' },
  support: { capability: 'text_generation', label: 'Modelo de suporte (ctx.supportModel)' },
  decisions: { capability: 'decisions', label: 'Decisions (ctx.decisions)' },
  embeddings: { capability: 'embeddings', label: 'Embeddings (ctx.embeddings)' },
  transcription: { capability: 'transcription', label: 'Transcrição (ctx.transcription)' },
  image: { capability: 'image_generation', label: 'Geração de Imagem (ctx.image)' },
  vision: { capability: 'image_input', label: 'Visão / Entrada de Imagem (ctx.vision)' },
  audio: { capability: 'audio_generation', label: 'Geração de Áudio / TTS (ctx.audio)' },
  audioInput: { capability: 'audio_input', label: 'Entrada de Áudio (ctx.audioInput)' },
  video: { capability: 'video_generation', label: 'Geração de Vídeo (ctx.video)' },
  videoInput: { capability: 'video_input', label: 'Entrada de Vídeo (ctx.videoInput)' },
};

export type PatchableDotAgentsCallee = 'defineHook' | 'defineHookPack' | 'defineTool' | 'defineToolPack';

export function cleanDotAgentsModelsConfig(models: DotAgentsModelsConfig | null | undefined): DotAgentsModelsConfig | null {
  if (!models) return null;
  const entries = DOTAGENTS_MODEL_SLOTS.map((key) => [key, typeof models[key] === 'string' ? models[key].trim() : ''] as const).filter(
    ([, value]) => value.length > 0 && value !== 'inherit' && value !== 'default',
  );
  if (entries.length === 0) return null;
  return Object.fromEntries(entries) as DotAgentsModelsConfig;
}

function formatModelsLiteral(models: DotAgentsModelsConfig): string {
  const lines = Object.entries(models).map(([key, value]) => `    ${key}: ${JSON.stringify(value)},`);
  return `models: {\n${lines.join('\n')}\n  }`;
}

function stopRegexForCallee(callee: PatchableDotAgentsCallee): RegExp {
  switch (callee) {
    case 'defineHook':
      return /\b(?:async\s+)?run\s*(?:\(|:)/;
    case 'defineHookPack':
      return /\bhooks\s*:/;
    case 'defineTool':
      return /\b(?:async\s+)?execute\s*(?:\(|:)/;
    case 'defineToolPack':
      return /\btools\s*:/;
  }
}

/**
 * Patches (inserts, updates, or removes) the top-level `models: { ... }`
 * property inside a `defineTool(...)`, `defineToolPack(...)`, `defineHook(...)`,
 * or `defineHookPack(...)` call while preserving the rest of the TS file intact.
 */
export function patchDotAgentsModelsInSource(source: string, callee: PatchableDotAgentsCallee, models: DotAgentsModelsConfig | null): string | null {
  const defineRegex = new RegExp(`\\b${callee}\\s*(?:<[\\s\\S]*?>)?\\s*\\(\\s*\\{`);
  const defineMatch = defineRegex.exec(source);
  if (!defineMatch) return null;
  const braceEnd = defineMatch.index + defineMatch[0].length;
  const tail = source.slice(braceEnd);
  const stopMatch = stopRegexForCallee(callee).exec(tail);
  const headerSlice = stopMatch ? tail.slice(0, stopMatch.index) : tail;
  const restSlice = stopMatch ? tail.slice(stopMatch.index) : '';
  const modelsRegex = /\n?[ \t]*models\s*:\s*\{[\s\S]*?\},?/;

  if (modelsRegex.test(headerSlice)) {
    const replacement = models ? `\n  ${formatModelsLiteral(models)},` : '';
    const updatedHeader = headerSlice.replace(modelsRegex, replacement);
    return `${source.slice(0, braceEnd)}${updatedHeader}${restSlice}`;
  }
  if (!models) return source;
  return `${source.slice(0, braceEnd)}\n  ${formatModelsLiteral(models)},${tail}`;
}
