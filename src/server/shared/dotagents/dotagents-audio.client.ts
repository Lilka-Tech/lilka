import type { SpeechModel } from 'ai';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import type { ProviderAuthField } from '@/server/shared/types/ai-provider.type';
import type { DotAgentsAudioClient, DotAgentsGenerateSpeechRequest, DotAgentsGenerateSpeechResult } from '@/shared/dotagents-sdk';
import { combineAbortSignals, type DotAgentsMediaIoPolicy, saveGeneratedMediaFile } from './dotagents-media-storage.helper';

export interface CreateDotAgentsAudioClientInput {
  readonly id: string;
  readonly modelName: string;
  readonly provider: string;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly authFields?: readonly ProviderAuthField[];
  readonly getSpeechModel: () => Promise<SpeechModel | null>;
  readonly mediaPolicy: DotAgentsMediaIoPolicy;
  readonly defaultSignal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}

const FORMAT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  opus: 'audio/opus',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

function wrapPcm16AsWav(pcm: Uint8Array, sampleRate = 24_000, channels = 1, bitsPerSample = 16): Uint8Array {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.byteLength, 40);
  return new Uint8Array(Buffer.concat([header, Buffer.from(pcm)]));
}

async function saveAudioResult(
  input: CreateDotAgentsAudioClientInput,
  request: DotAgentsGenerateSpeechRequest,
  text: string,
  bytes: Uint8Array,
  mimeType: string,
  format: string,
): Promise<DotAgentsGenerateSpeechResult> {
  const audio = await saveGeneratedMediaFile({
    bytes,
    mimeType,
    kind: 'audio',
    promptHint: text,
    outputPath: request.outputPath,
    policy: input.mediaPolicy,
  });
  return { audio, format, model: input.modelName, provider: input.provider };
}

async function generateViaSpeechModel(
  input: CreateDotAgentsAudioClientInput,
  speechModel: SpeechModel,
  request: DotAgentsGenerateSpeechRequest,
  text: string,
  requestedFormat: string,
  abortSignal?: AbortSignal,
): Promise<DotAgentsGenerateSpeechResult> {
  const sdk = await loadAiRuntime();
  const response = await sdk.experimental_generateSpeech({
    model: speechModel,
    text,
    ...(request.voice ? { voice: request.voice } : {}),
    outputFormat: requestedFormat,
    ...(request.instructions ? { instructions: request.instructions } : {}),
    ...(request.speed !== undefined ? { speed: request.speed } : {}),
    ...(request.language ? { language: request.language } : {}),
    ...(abortSignal ? { abortSignal } : {}),
  });
  const rawBytes = response.audio.uint8Array ?? Uint8Array.from(Buffer.from(response.audio.base64, 'base64'));
  const format = response.audio.format || requestedFormat;
  const mimeType = response.audio.mediaType || FORMAT_MIME[format] || 'audio/mpeg';
  return await saveAudioResult(input, request, text, rawBytes, mimeType, format);
}

async function generateViaGoogleTts(
  input: CreateDotAgentsAudioClientInput,
  fetchFn: typeof fetch,
  request: DotAgentsGenerateSpeechRequest,
  text: string,
  abortSignal?: AbortSignal,
): Promise<DotAgentsGenerateSpeechResult> {
  const apiKey = input.apiKey?.trim();
  if (!apiKey) throw new Error('DOTAGENTS_AUDIO_API_KEY_REQUIRED: Configure the Google API key in Console › Providers.');
  const base = (input.baseUrl?.trim() || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const url = new URL(`${base}/models/${encodeURIComponent(input.modelName)}:generateContent`);
  url.searchParams.set('key', apiKey);
  const promptText = request.instructions ? `${request.instructions}\n\n${text}` : text;
  const res = await fetchFn(url.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        ...(request.voice ? { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: request.voice } } } } : {}),
      },
    }),
    signal: abortSignal,
  });
  if (!res.ok) throw new Error(`DOTAGENTS_AUDIO_GOOGLE_HTTP_${res.status}`);
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }>;
  };
  const inline = json.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
  if (!inline?.data) throw new Error('DOTAGENTS_AUDIO_EMPTY_RESULT: Google TTS response contained no audio payload.');
  const rawBytes = Uint8Array.from(Buffer.from(inline.data, 'base64'));
  const isRawPcm = Boolean(inline.mimeType?.toLowerCase().includes('l16') || inline.mimeType?.toLowerCase().includes('pcm'));
  const bytes = isRawPcm ? wrapPcm16AsWav(rawBytes) : rawBytes;
  const mimeType = isRawPcm ? 'audio/wav' : inline.mimeType || 'audio/wav';
  const format = isRawPcm ? 'wav' : mimeType.includes('mpeg') ? 'mp3' : 'wav';
  return await saveAudioResult(input, request, text, bytes, mimeType, format);
}

function applyAudioAuth(url: URL, headers: Record<string, string>, input: CreateDotAgentsAudioClientInput): void {
  const authFields = input.authFields ?? [];
  if (authFields.length === 0 && input.apiKey?.trim()) {
    headers.Authorization = `Bearer ${input.apiKey.trim()}`;
  }
  for (const field of authFields) {
    if (!field.value?.trim()) continue;
    const value = `${field.prefix ?? ''}${field.value}`;
    if (field.target === 'header') headers[field.name] = value;
    if (field.target === 'query') url.searchParams.set(field.name, value);
  }
}

async function generateViaOpenAiCompatible(
  input: CreateDotAgentsAudioClientInput,
  fetchFn: typeof fetch,
  request: DotAgentsGenerateSpeechRequest,
  text: string,
  requestedFormat: string,
  abortSignal?: AbortSignal,
): Promise<DotAgentsGenerateSpeechResult> {
  const base = input.baseUrl?.trim().replace(/\/+$/, '');
  if (!base) {
    throw new Error(`DOTAGENTS_AUDIO_UNSUPPORTED: Provider "${input.provider}" does not define a baseUrl for /audio/speech.`);
  }
  const url = new URL(/\/audio\/speech$/i.test(base) ? base : `${base}/audio/speech`);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  applyAudioAuth(url, headers, input);

  const response = await fetchFn(url.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: input.modelName,
      input: text,
      voice: request.voice || 'alloy',
      response_format: requestedFormat,
      ...(request.speed !== undefined ? { speed: request.speed } : {}),
      ...(request.instructions ? { instructions: request.instructions } : {}),
    }),
    signal: abortSignal,
  });
  if (!response.ok) throw new Error(`DOTAGENTS_AUDIO_HTTP_${response.status}`);

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new Error('DOTAGENTS_AUDIO_EMPTY_RESULT: Provider returned an empty audio stream.');
  }
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim();
  const mimeType = contentType?.startsWith('audio/') ? contentType : (FORMAT_MIME[requestedFormat] ?? 'audio/mpeg');
  return await saveAudioResult(input, request, text, bytes, mimeType, requestedFormat);
}

/**
 * Runtime-agnostic speech / audio generation (TTS) client.
 * Supports AI SDK `experimental_generateSpeech`, Google Gemini TTS, and
 * OpenAI-compatible `/audio/speech` endpoints (Kokoro, ElevenLabs compat, etc.).
 */
export function createDotAgentsAudioClient(input: CreateDotAgentsAudioClientInput): DotAgentsAudioClient {
  const fetchFn = input.fetchImpl ?? providerFetch;

  return {
    id: input.id,
    provider: input.provider,

    async generateSpeech(request: DotAgentsGenerateSpeechRequest): Promise<DotAgentsGenerateSpeechResult> {
      const text = request.text.trim();
      if (!text) {
        throw new Error('DOTAGENTS_AUDIO_TEXT_REQUIRED: A non-empty text string is required to generate speech.');
      }
      const abortSignal = combineAbortSignals(request.signal, input.defaultSignal);
      const requestedFormat = request.format ?? 'mp3';
      const speechModel = await input.getSpeechModel();

      if (speechModel) {
        return await generateViaSpeechModel(input, speechModel, request, text, requestedFormat, abortSignal);
      }
      if (input.provider.toLowerCase() === ProviderName.GOOGLE) {
        return await generateViaGoogleTts(input, fetchFn, request, text, abortSignal);
      }
      return await generateViaOpenAiCompatible(input, fetchFn, request, text, requestedFormat, abortSignal);
    },
  };
}
