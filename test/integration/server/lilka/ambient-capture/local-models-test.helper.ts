import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import type { PinoLogger } from 'nestjs-pino';
import type { DataSource } from 'typeorm';
import { LocalOnnxRuntimeService } from '@/server/lilka/models/application/services/local-onnx-runtime.service';
import { type LocalTranscriptionModel, TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import type { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { createDotAgentsDecisionsClient, createDotAgentsModelClient } from '@/server/shared/dotagents';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { DotAgentsDecisionsClient, DotAgentsEmbeddingsClient, DotAgentsModelClient } from '@/shared/dotagents-sdk';

const execFileAsync = promisify(execFile);

export const REQUIRE_LOCAL_MODELS = process.env.LILKA_REQUIRE_LOCAL_MODELS === '1' || process.env.LILKA_REQUIRE_LOCAL_MODELS === 'true';

const PREFERRED_MLX_MODELS = ['llm-inner/Qwen4-35B-A3B', 'mlx-community/Qwen3.5-9B-4bit', 'mlx-community/Qwen3.8-27B-4bit'] as const;
const HEX_CLI_PATH = '/Applications/Hex.app/Contents/MacOS/hex';

const SILENT_LOGGER = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
  trace: () => undefined,
  fatal: () => undefined,
  setContext: () => undefined,
} as unknown as PinoLogger;

export interface DiscoveredDecisionsModel {
  readonly modelName: string;
  readonly providerName: string;
  readonly baseUrl: string;
  readonly endpoint: string;
  readonly client: DotAgentsDecisionsClient;
}

export interface DiscoveredLlmModel {
  readonly modelName: string;
  readonly providerName: string;
  readonly baseUrl: string;
  readonly client: DotAgentsModelClient;
}

export interface DiscoveredEmbeddingsModel {
  readonly modelName: string;
  readonly dimension: number;
  readonly runtime: LocalOnnxRuntimeService;
  readonly client: DotAgentsEmbeddingsClient;
}

export interface DiscoveredTranscriptionModel {
  readonly model: LocalTranscriptionModel;
  readonly backend: 'hex_cohere' | 'whisper_cli';
  readonly service: TranscriptionService;
  readonly canSynthesizeSpeech: boolean;
}

export interface DiscoveredLocalModels {
  readonly decisions: DiscoveredDecisionsModel | null;
  readonly llm: DiscoveredLlmModel | null;
  readonly embeddings: DiscoveredEmbeddingsModel | null;
  readonly transcription: DiscoveredTranscriptionModel | null;
  readonly missing: readonly string[];
  dispose(): Promise<void>;
}

async function probeLayaDecisions(): Promise<DiscoveredDecisionsModel | null> {
  const root = (process.env.LILKA_TEST_LAYA_URL ?? 'http://127.0.0.1:1235').replace(/\/+$/, '');
  try {
    const res = await fetch(`${root}/health`, { signal: AbortSignal.timeout(2_000) });
    if (!res.ok) return null;
    const payload = (await res.json()) as { status?: string; loaded?: string[] };
    if (payload.status !== 'ok') return null;
    const loaded = Array.isArray(payload.loaded) ? payload.loaded : [];
    const modelName = loaded.includes('typed-decisions') ? 'laya-typed-decisions' : 'laya-multilingual';
    const baseUrl = `${root}/v1`;
    const client = createDotAgentsDecisionsClient({
      settings: {
        version: 1,
        enabled: true,
        provider: 'typesafe-systemone',
        baseUrl,
        model: modelName,
        secretName: 'SYSTEM_ONE_API_KEY',
        timeoutMs: 12_000,
        onProviderError: 'failOpen',
      },
      apiKey: 'local',
    });
    return {
      modelName,
      providerName: 'laya-local',
      baseUrl,
      endpoint: `${baseUrl}/systemone`,
      client,
    };
  } catch {
    return null;
  }
}

async function probeMlxLlm(): Promise<DiscoveredLlmModel | null> {
  const baseUrl = (process.env.LILKA_TEST_MLX_URL ?? 'http://127.0.0.1:18080/v1').replace(/\/+$/, '');
  try {
    const res = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(2_000) });
    if (!res.ok) return null;
    const payload = (await res.json()) as { data?: Array<{ id?: string }> };
    const available = (payload.data ?? []).map((entry) => entry.id?.trim() ?? '').filter(Boolean);
    if (available.length === 0) return null;
    const preferred = PREFERRED_MLX_MODELS.find((candidate) => available.includes(candidate)) ?? available[0]!;
    const provider = createOpenAICompatible({ name: 'm5-hub', baseURL: baseUrl, apiKey: 'local' });
    const languageModel = provider.chatModel(preferred) as unknown as LanguageModel;
    const client = createDotAgentsModelClient({
      id: `m5-hub/${preferred}`,
      provider: 'm5-hub',
      getLanguageModel: async () => languageModel,
    });
    return {
      modelName: preferred,
      providerName: 'm5-hub',
      baseUrl,
      client,
    };
  } catch {
    return null;
  }
}

async function linkReadOnlyCache(sourceDir: string, targetDir: string): Promise<void> {
  if (!existsSync(sourceDir) || existsSync(targetDir)) return;
  await symlink(sourceDir, targetDir, 'dir');
}

async function probeLocalOnnxEmbeddings(tempDataDir: string): Promise<DiscoveredEmbeddingsModel | null> {
  const realDataDir = process.env.LILKA_REAL_DATA_DIR ?? join(homedir(), '.config/lilkatech/lilka');
  const realLocalModelsDir = process.env.LILKA_REAL_LOCAL_MODELS_DIR ?? join(realDataDir, 'local-models');
  const manifestPath = join(realLocalModelsDir, 'manifest.json');
  if (!existsSync(manifestPath)) return null;

  try {
    const raw = await readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as { models?: Record<string, { modelName?: string; slot?: string; dimension?: number }> };
    const entry = Object.values(manifest.models ?? {}).find((item) => item.slot === 'embeddings' && Boolean(item.modelName));
    if (!entry?.modelName) return null;

    await mkdir(tempDataDir, { recursive: true, mode: 0o700 });
    await linkReadOnlyCache(realLocalModelsDir, join(tempDataDir, 'local-models'));
    await linkReadOnlyCache(join(realDataDir, 'local-runtime'), join(tempDataDir, 'local-runtime'));

    const runtime = new LocalOnnxRuntimeService(SILENT_LOGGER);
    const modelName = entry.modelName;
    const client: DotAgentsEmbeddingsClient = {
      backend: 'local-onnx',
      model: modelName,
      async embed(input, options) {
        const texts = typeof input === 'string' ? [input] : [...input];
        if (texts.length === 0) return { vectors: [], model: modelName, dimension: 0 };
        const vectors = await runtime.embed(modelName, texts, options?.mode);
        return { vectors, model: modelName, dimension: vectors[0]?.length ?? entry.dimension ?? 0 };
      },
    };
    return {
      modelName,
      dimension: entry.dimension ?? 384,
      runtime,
      client,
    };
  } catch {
    return null;
  }
}

async function commandExists(command: string, args: readonly string[]): Promise<boolean> {
  try {
    await execFileAsync(command, [...args], { timeout: 3_000 });
    return true;
  } catch {
    return false;
  }
}

async function probeLocalTranscription(onnxRuntime?: LocalOnnxRuntimeService): Promise<DiscoveredTranscriptionModel | null> {
  const hasHexCohere = existsSync(HEX_CLI_PATH);
  const whisperTinyPath = join(homedir(), '.cache', 'whisper', 'tiny.pt');
  const hasWhisperCli = existsSync(whisperTinyPath) && (await commandExists('which', ['whisper']));
  if (!hasHexCohere && !hasWhisperCli) return null;

  const model: LocalTranscriptionModel = hasHexCohere ? 'cohere_transcribe_2' : 'tiny';
  const backend: DiscoveredTranscriptionModel['backend'] = hasHexCohere ? 'hex_cohere' : 'whisper_cli';
  const [hasSay, hasFfmpeg] = await Promise.all([commandExists('which', ['say']), commandExists('which', ['ffmpeg'])]);

  const selectedModelId = '11111111-1111-4111-8111-111111111111';
  const userSettings = {
    execute: async () => ({
      transcriptionModelId: selectedModelId,
      transcriptionCredentialId: null,
      transcriptionLanguage: null,
    }),
  } as unknown as GetOrCreateDefaultUserSettingsUseCase;

  const catalogDataSource = {
    getRepository: () => ({
      findOne: async () => ({
        id: selectedModelId,
        name: model,
        interactionKind: 'transcription',
        inputModalities: ['audio'],
        outputModalities: ['text', 'transcription'],
        provider: { id: '22222222-2222-4222-8222-222222222222', name: ProviderName.WHISPER_LOCAL },
      }),
    }),
  } as unknown as DataSource;

  const service = new TranscriptionService(new FileValidationService(SILENT_LOGGER), userSettings, undefined, catalogDataSource, onnxRuntime);
  return {
    model,
    backend,
    service,
    canSynthesizeSpeech: hasSay && hasFfmpeg,
  };
}

export async function discoverLocalTestModels(tempDataDir: string): Promise<DiscoveredLocalModels> {
  const [decisions, llm, embeddings] = await Promise.all([probeLayaDecisions(), probeMlxLlm(), probeLocalOnnxEmbeddings(tempDataDir)]);
  const transcription = await probeLocalTranscription(embeddings?.runtime);

  const missing: string[] = [];
  if (!decisions) missing.push('decisions (laya-local on http://127.0.0.1:1235)');
  if (!llm) missing.push('llm (m5-hub MLX on http://127.0.0.1:18080/v1)');
  if (!embeddings) missing.push('embeddings (local-onnx cache in ~/.config/lilkatech/lilka/local-models)');
  if (!transcription) missing.push('transcription (Hex cohere_transcribe_2 or whisper tiny)');

  if (REQUIRE_LOCAL_MODELS && missing.length > 0) {
    throw new Error(`LILKA_REQUIRE_LOCAL_MODELS=1 failed; missing local runtimes: ${missing.join(', ')}`);
  }

  return {
    decisions,
    llm,
    embeddings,
    transcription,
    missing,
    async dispose() {
      await embeddings?.runtime.onModuleDestroy().catch(() => undefined);
    },
  };
}

const VOICE_CANDIDATES: Record<'pt' | 'en', readonly string[]> = {
  pt: ['Luciana', 'Eddy (Português (Brasil))', 'Reed (Português (Brasil))'],
  en: ['Samantha', 'Eddy (Inglês (EUA))', 'Daniel'],
};

async function renderAiffWithFallbackVoice(text: string, aiffPath: string, lang: 'pt' | 'en'): Promise<void> {
  for (const voice of VOICE_CANDIDATES[lang]) {
    try {
      await execFileAsync('say', ['-v', voice, '-o', aiffPath, text], { timeout: 15_000 });
      return;
    } catch {
      // Try next voice installed on this macOS host.
    }
  }
  await execFileAsync('say', ['-o', aiffPath, text], { timeout: 15_000 });
}

export async function synthesizeSpeechWav(text: string, wavPath: string, lang: 'pt' | 'en'): Promise<void> {
  const aiffPath = `${wavPath}.aiff`;
  try {
    await renderAiffWithFallbackVoice(text, aiffPath, lang);
    await execFileAsync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', aiffPath, '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1', wavPath], {
      timeout: 15_000,
    });
  } finally {
    await unlink(aiffPath).catch(() => undefined);
  }
}
