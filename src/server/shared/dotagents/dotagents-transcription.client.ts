import { basename } from 'node:path';
import type { LanguageModel, TranscriptionModel } from 'ai';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import type { ProviderAuthField } from '@/server/shared/types/ai-provider.type';
import type { DotAgentsTranscribeRequest, DotAgentsTranscribeResult, DotAgentsTranscriptionClient } from '@/shared/dotagents-sdk';
import { combineAbortSignals, type DotAgentsMediaIoPolicy, readValidatedMediaFile } from './dotagents-media-storage.helper';

export interface CreateDotAgentsTranscriptionClientInput {
  readonly id: string;
  readonly modelName: string;
  readonly provider: string;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly authFields?: readonly ProviderAuthField[];
  readonly getTranscriptionModel?: () => Promise<TranscriptionModel | null>;
  readonly getAudioInputLanguageModel?: () => Promise<LanguageModel>;
  readonly runLocalWhisper?: (req: { path: string; model: string; language?: string }) => Promise<{
    sourcePath: string;
    transcript: string;
    language: string | null;
    durationSeconds: number | null;
    segments: Array<{ start: number; end: number; text: string }>;
  }>;
  readonly mediaPolicy: DotAgentsMediaIoPolicy;
  readonly defaultSignal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

type LoadedAudioFile = Awaited<ReturnType<typeof readValidatedMediaFile>>;

async function transcribeViaSdk(
  input: CreateDotAgentsTranscriptionClientInput,
  transcriptionModel: TranscriptionModel,
  loaded: LoadedAudioFile,
  request: DotAgentsTranscribeRequest,
  abortSignal?: AbortSignal,
): Promise<DotAgentsTranscribeResult> {
  const sdk = await loadAiRuntime();
  const providerOptions =
    request.language || request.prompt
      ? {
          [input.provider.toLowerCase()]: {
            ...(request.language ? { language: request.language } : {}),
            ...(request.prompt ? { prompt: request.prompt } : {}),
          },
        }
      : undefined;
  const result = await sdk.experimental_transcribe({
    model: transcriptionModel,
    audio: loaded.bytes,
    ...(providerOptions ? { providerOptions: providerOptions as never } : {}),
    ...(abortSignal ? { abortSignal } : {}),
  });
  return {
    sourcePath: loaded.path,
    transcript: result.text.trim(),
    language: result.language ?? request.language ?? null,
    durationSeconds: result.durationInSeconds ?? null,
    segments: (result.segments ?? []).map((segment) => ({
      start: segment.startSecond,
      end: segment.endSecond,
      text: segment.text.trim(),
    })),
    model: input.modelName,
    provider: input.provider,
  };
}

async function transcribeViaAudioLlm(
  input: CreateDotAgentsTranscriptionClientInput,
  languageModel: LanguageModel,
  loaded: LoadedAudioFile,
  request: DotAgentsTranscribeRequest,
  abortSignal?: AbortSignal,
): Promise<DotAgentsTranscribeResult> {
  const sdk = await loadAiRuntime();
  const instruction = [
    'Transcribe the provided audio accurately and verbatim. Return ONLY the transcript text without commentary.',
    request.language ? `Expected language: ${request.language}.` : '',
    request.prompt ? `Additional context: ${request.prompt}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const response = await sdk.generateText({
    model: languageModel,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: instruction },
          { type: 'file', data: loaded.bytes, mediaType: loaded.mimeType, filename: basename(loaded.path) },
        ],
      },
    ],
    ...(abortSignal ? { abortSignal } : {}),
  });
  return {
    sourcePath: loaded.path,
    transcript: response.text.trim(),
    language: request.language ?? null,
    durationSeconds: null,
    segments: [],
    model: input.modelName,
    provider: input.provider,
  };
}

function parseOpenAiSegments(raw: unknown): Array<{ start: number; end: number; text: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ start: number; end: number; text: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const seg = item as { start?: unknown; end?: unknown; text?: unknown };
    if (typeof seg.text === 'string' && typeof seg.start === 'number' && typeof seg.end === 'number') {
      out.push({ start: seg.start, end: seg.end, text: seg.text.trim() });
    }
  }
  return out;
}

async function transcribeViaOpenAiCompatible(
  input: CreateDotAgentsTranscriptionClientInput,
  fetchFn: typeof fetch,
  loaded: LoadedAudioFile,
  request: DotAgentsTranscribeRequest,
  abortSignal?: AbortSignal,
): Promise<DotAgentsTranscribeResult> {
  const base = input.baseUrl?.trim().replace(/\/+$/, '');
  if (!base) {
    throw new Error(`DOTAGENTS_TRANSCRIPTION_UNSUPPORTED: Provider "${input.provider}" does not define a baseUrl for /audio/transcriptions.`);
  }
  const url = new URL(/\/audio\/transcriptions$/i.test(base) ? base : `${base}/audio/transcriptions`);
  const form = new FormData();
  form.set('model', input.modelName);
  form.set('file', new Blob([Buffer.from(loaded.bytes)], { type: loaded.mimeType }), basename(loaded.path));
  if (request.language) form.set('language', request.language);
  if (request.prompt) form.set('prompt', request.prompt);

  const headers = new Headers();
  const authFields = input.authFields ?? [];
  if (authFields.length === 0 && input.apiKey?.trim()) {
    headers.set('Authorization', `Bearer ${input.apiKey.trim()}`);
  }
  for (const field of authFields) {
    if (!field.value?.trim()) continue;
    const value = `${field.prefix ?? ''}${field.value}`;
    if (field.target === 'header') headers.set(field.name, value);
    if (field.target === 'query') url.searchParams.set(field.name, value);
  }

  const response = await fetchFn(url.toString(), { method: 'POST', headers, body: form, signal: abortSignal });
  if (!response.ok) throw new Error(`DOTAGENTS_TRANSCRIPTION_HTTP_${response.status}`);
  const parsed = (await response.json()) as { text?: unknown; language?: unknown; duration?: unknown; segments?: unknown };
  return {
    sourcePath: loaded.path,
    transcript: typeof parsed.text === 'string' ? parsed.text.trim() : '',
    language: typeof parsed.language === 'string' ? parsed.language : (request.language ?? null),
    durationSeconds: typeof parsed.duration === 'number' && Number.isFinite(parsed.duration) ? parsed.duration : null,
    segments: parseOpenAiSegments(parsed.segments),
    model: input.modelName,
    provider: input.provider,
  };
}

/**
 * Runtime-agnostic speech-to-text transcription client supporting:
 * 1. Local Whisper (when provider is `whisper-local`)
 * 2. AI SDK v6 `experimental_transcribe` (OpenAI, Groq)
 * 3. OpenAI-compatible `/audio/transcriptions` HTTP fallback
 * 4. Multimodal `audio_input` LLM fallback (e.g. Gemini)
 */
export function createDotAgentsTranscriptionClient(input: CreateDotAgentsTranscriptionClientInput): DotAgentsTranscriptionClient {
  const fetchFn = input.fetchImpl ?? providerFetch;

  return {
    id: input.id,
    provider: input.provider,

    async transcribe(request: DotAgentsTranscribeRequest): Promise<DotAgentsTranscribeResult> {
      const abortSignal = combineAbortSignals(request.signal, input.defaultSignal);
      const loaded = await readValidatedMediaFile(request.path, input.mediaPolicy, 'audio/mpeg', MAX_AUDIO_BYTES);

      if (input.runLocalWhisper) {
        const local = await input.runLocalWhisper({ path: loaded.path, model: input.modelName, language: request.language });
        return { ...local, model: input.modelName, provider: input.provider };
      }

      const transcriptionModel = input.getTranscriptionModel ? await input.getTranscriptionModel() : null;
      if (transcriptionModel) {
        return await transcribeViaSdk(input, transcriptionModel, loaded, request, abortSignal);
      }

      if (input.getAudioInputLanguageModel) {
        const languageModel = await input.getAudioInputLanguageModel();
        return await transcribeViaAudioLlm(input, languageModel, loaded, request, abortSignal);
      }

      return await transcribeViaOpenAiCompatible(input, fetchFn, loaded, request, abortSignal);
    },
  };
}
