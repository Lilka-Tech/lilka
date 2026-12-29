import type { CapabilityModelSlot } from './capability-defaults.schema';
import type { ModelInteractionKind } from './model-capabilities';
import type { ModelPipelineTask } from './model-pipeline-tasks';

export type LocalModelEngine = 'local-onnx' | 'ollama';

export interface LocalDownloadableModelPreset {
  readonly id: string;
  readonly engine: LocalModelEngine;
  readonly modelName: string;
  readonly displayName: string;
  readonly slot: CapabilityModelSlot;
  readonly descriptionKey: string;
  readonly sizeLabel: string;
  readonly approximateBytes: number;
  readonly recommended: boolean;
  readonly dimension?: number;
  readonly languages?: string;
  readonly queryPrefix?: string;
  readonly passagePrefix?: string;
  readonly interactionKind: ModelInteractionKind;
  readonly inputModalities: readonly string[];
  readonly outputModalities: readonly string[];
  readonly pipelineTag?: ModelPipelineTask;
}

export const SLOTS_WITH_LOCAL_DOWNLOAD: readonly CapabilityModelSlot[] = ['embeddings', 'transcription', 'decisions', 'transcriptCleanup', 'imageInput'];

export const LOCAL_DOWNLOADABLE_MODEL_PRESETS: readonly LocalDownloadableModelPreset[] = [
  // ONNX Embeddings (zero external dependencies)
  {
    id: 'onnx:Xenova/multilingual-e5-small',
    engine: 'local-onnx',
    modelName: 'Xenova/multilingual-e5-small',
    displayName: 'Multilingual E5 Small',
    slot: 'embeddings',
    descriptionKey: 'localModels.preset.multilingualE5Small',
    sizeLabel: '~118 MB',
    approximateBytes: 118 * 1024 * 1024,
    recommended: true,
    dimension: 384,
    languages: 'PT · EN · ES · 100+',
    queryPrefix: 'query: ',
    passagePrefix: 'passage: ',
    interactionKind: 'embedding',
    inputModalities: ['text'],
    outputModalities: ['embedding'],
    pipelineTag: 'feature-extraction',
  },
  {
    id: 'onnx:Xenova/all-MiniLM-L6-v2',
    engine: 'local-onnx',
    modelName: 'Xenova/all-MiniLM-L6-v2',
    displayName: 'all-MiniLM-L6-v2',
    slot: 'embeddings',
    descriptionKey: 'localModels.preset.allMiniLm',
    sizeLabel: '~23 MB',
    approximateBytes: 23 * 1024 * 1024,
    recommended: false,
    dimension: 384,
    languages: 'EN',
    interactionKind: 'embedding',
    inputModalities: ['text'],
    outputModalities: ['embedding'],
    pipelineTag: 'feature-extraction',
  },
  {
    id: 'onnx:nomic-ai/nomic-embed-text-v1.5',
    engine: 'local-onnx',
    modelName: 'nomic-ai/nomic-embed-text-v1.5',
    displayName: 'Nomic Embed Text v1.5',
    slot: 'embeddings',
    descriptionKey: 'localModels.preset.nomicEmbedOnnx',
    sizeLabel: '~137 MB',
    approximateBytes: 137 * 1024 * 1024,
    recommended: false,
    dimension: 768,
    languages: 'EN',
    queryPrefix: 'search_query: ',
    passagePrefix: 'search_document: ',
    interactionKind: 'embedding',
    inputModalities: ['text'],
    outputModalities: ['embedding'],
    pipelineTag: 'feature-extraction',
  },

  // ONNX Transcription (zero external dependencies)
  {
    id: 'onnx:onnx-community/whisper-base',
    engine: 'local-onnx',
    modelName: 'onnx-community/whisper-base',
    displayName: 'Whisper Base (ONNX)',
    slot: 'transcription',
    descriptionKey: 'localModels.preset.whisperBase',
    sizeLabel: '~75 MB',
    approximateBytes: 75 * 1024 * 1024,
    recommended: true,
    languages: 'PT · EN · ES · 99+',
    interactionKind: 'transcription',
    inputModalities: ['audio'],
    outputModalities: ['text', 'transcription'],
    pipelineTag: 'automatic-speech-recognition',
  },
  {
    id: 'onnx:onnx-community/whisper-small',
    engine: 'local-onnx',
    modelName: 'onnx-community/whisper-small',
    displayName: 'Whisper Small (ONNX)',
    slot: 'transcription',
    descriptionKey: 'localModels.preset.whisperSmall',
    sizeLabel: '~250 MB',
    approximateBytes: 250 * 1024 * 1024,
    recommended: false,
    languages: 'PT · EN · ES · 99+',
    interactionKind: 'transcription',
    inputModalities: ['audio'],
    outputModalities: ['text', 'transcription'],
    pipelineTag: 'automatic-speech-recognition',
  },
  {
    id: 'onnx:onnx-community/whisper-tiny',
    engine: 'local-onnx',
    modelName: 'onnx-community/whisper-tiny',
    displayName: 'Whisper Tiny (ONNX)',
    slot: 'transcription',
    descriptionKey: 'localModels.preset.whisperTiny',
    sizeLabel: '~40 MB',
    approximateBytes: 40 * 1024 * 1024,
    recommended: false,
    languages: 'PT · EN · ES · 99+',
    interactionKind: 'transcription',
    inputModalities: ['audio'],
    outputModalities: ['text', 'transcription'],
    pipelineTag: 'automatic-speech-recognition',
  },

  // ONNX Decisions (zero external dependencies)
  {
    id: 'onnx:Xenova/mDeBERTa-v3-base-mnli-xnli',
    engine: 'local-onnx',
    modelName: 'Xenova/mDeBERTa-v3-base-mnli-xnli',
    displayName: 'mDeBERTa v3 Base NLI',
    slot: 'decisions',
    descriptionKey: 'localModels.preset.mdebertaNli',
    sizeLabel: '~280 MB',
    approximateBytes: 280 * 1024 * 1024,
    recommended: true,
    languages: 'PT · EN · ES · 100+',
    interactionKind: 'choice',
    inputModalities: ['text'],
    outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
    pipelineTag: 'closed-decision',
  },
  {
    id: 'onnx:Xenova/nli-deberta-v3-xsmall',
    engine: 'local-onnx',
    modelName: 'Xenova/nli-deberta-v3-xsmall',
    displayName: 'DeBERTa v3 xSmall NLI',
    slot: 'decisions',
    descriptionKey: 'localModels.preset.debertaXsmallNli',
    sizeLabel: '~45 MB',
    approximateBytes: 45 * 1024 * 1024,
    recommended: false,
    languages: 'EN',
    interactionKind: 'choice',
    inputModalities: ['text'],
    outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
    pipelineTag: 'closed-decision',
  },

  // Optional Ollama pull presets
  {
    id: 'ollama:nomic-embed-text',
    engine: 'ollama',
    modelName: 'nomic-embed-text',
    displayName: 'nomic-embed-text',
    slot: 'embeddings',
    descriptionKey: 'localModels.preset.ollamaNomicEmbed',
    sizeLabel: '~274 MB',
    approximateBytes: 274 * 1024 * 1024,
    recommended: false,
    dimension: 768,
    languages: 'EN',
    interactionKind: 'embedding',
    inputModalities: ['text'],
    outputModalities: ['embedding'],
    pipelineTag: 'feature-extraction',
  },
  {
    id: 'ollama:bge-m3',
    engine: 'ollama',
    modelName: 'bge-m3',
    displayName: 'bge-m3',
    slot: 'embeddings',
    descriptionKey: 'localModels.preset.ollamaBgeM3',
    sizeLabel: '~1.2 GB',
    approximateBytes: 1200 * 1024 * 1024,
    recommended: false,
    dimension: 1024,
    languages: 'PT · EN · ES · 100+',
    interactionKind: 'embedding',
    inputModalities: ['text'],
    outputModalities: ['embedding'],
    pipelineTag: 'feature-extraction',
  },
  {
    id: 'ollama:qwen2.5:1.5b',
    engine: 'ollama',
    modelName: 'qwen2.5:1.5b',
    displayName: 'Qwen 2.5 1.5B',
    slot: 'transcriptCleanup',
    descriptionKey: 'localModels.preset.ollamaQwenCleanup',
    sizeLabel: '~986 MB',
    approximateBytes: 986 * 1024 * 1024,
    recommended: true,
    languages: 'PT · EN · ES · 29+',
    interactionKind: 'generative',
    inputModalities: ['text'],
    outputModalities: ['text'],
    pipelineTag: 'text-generation',
  },
  {
    id: 'ollama:llama3.2:3b',
    engine: 'ollama',
    modelName: 'llama3.2:3b',
    displayName: 'Llama 3.2 3B',
    slot: 'transcriptCleanup',
    descriptionKey: 'localModels.preset.ollamaLlamaCleanup',
    sizeLabel: '~2.0 GB',
    approximateBytes: 2000 * 1024 * 1024,
    recommended: false,
    languages: 'PT · EN · ES',
    interactionKind: 'generative',
    inputModalities: ['text'],
    outputModalities: ['text'],
    pipelineTag: 'text-generation',
  },
  {
    id: 'ollama:qwen2.5vl:3b',
    engine: 'ollama',
    modelName: 'qwen2.5vl:3b',
    displayName: 'Qwen 2.5 VL 3B',
    slot: 'imageInput',
    descriptionKey: 'localModels.preset.ollamaQwenVl',
    sizeLabel: '~3.2 GB',
    approximateBytes: 3200 * 1024 * 1024,
    recommended: true,
    languages: 'PT · EN · ES',
    interactionKind: 'generative',
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    pipelineTag: 'image-text-to-text',
  },
  {
    id: 'ollama:moondream',
    engine: 'ollama',
    modelName: 'moondream',
    displayName: 'Moondream',
    slot: 'imageInput',
    descriptionKey: 'localModels.preset.ollamaMoondream',
    sizeLabel: '~1.7 GB',
    approximateBytes: 1700 * 1024 * 1024,
    recommended: false,
    languages: 'EN',
    interactionKind: 'generative',
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    pipelineTag: 'image-text-to-text',
  },
];

const PRESETS_BY_ID = new Map(LOCAL_DOWNLOADABLE_MODEL_PRESETS.map((preset) => [preset.id, preset]));

export function listLocalPresetsForSlot(slot?: CapabilityModelSlot): readonly LocalDownloadableModelPreset[] {
  if (!slot) return LOCAL_DOWNLOADABLE_MODEL_PRESETS;
  return LOCAL_DOWNLOADABLE_MODEL_PRESETS.filter((preset) => preset.slot === slot);
}

export function getLocalPresetById(id: string): LocalDownloadableModelPreset | undefined {
  return PRESETS_BY_ID.get(id);
}

export function findOnnxPresetByModelName(modelName: string): LocalDownloadableModelPreset | undefined {
  return LOCAL_DOWNLOADABLE_MODEL_PRESETS.find((preset) => preset.engine === 'local-onnx' && preset.modelName === modelName);
}

export function slotSupportsLocalDownload(slot: CapabilityModelSlot): boolean {
  return SLOTS_WITH_LOCAL_DOWNLOAD.includes(slot);
}
