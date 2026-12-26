import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';

export const REMOTE_TRANSCRIPTION_MAX_BYTES = 25 * 1024 * 1024;
const CHUNK_TARGET_BYTES = 18 * 1024 * 1024;
const supportedExtensions = new Set(['.flac', '.mp3', '.mp4', '.mpeg', '.mpga', '.m4a', '.ogg', '.wav', '.webm']);

export type RemoteWordTiming = {
  start: number;
  end: number;
  text: string;
};

export type RemoteTranscriptionSegment = {
  start: number;
  end: number;
  text: string;
};

export type RemoteTranscriptionResult = {
  transcript: string;
  language: string | null;
  durationSeconds: number | null;
  segments: RemoteTranscriptionSegment[];
  words: RemoteWordTiming[];
};

type WavChunk = {
  buffer: Buffer;
  offsetSeconds: number;
  durationSeconds: number;
};

export function sliceWavBufferIntoChunks(raw: Buffer, maxChunkBytes = CHUNK_TARGET_BYTES): WavChunk[] | null {
  if (raw.length < 44 || raw.toString('ascii', 0, 4) !== 'RIFF' || raw.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  const channels = raw.readUInt16LE(22);
  const sampleRate = raw.readUInt32LE(24);
  const byteRate = raw.readUInt32LE(28);
  const blockAlign = raw.readUInt16LE(32);
  const bitsPerSample = raw.readUInt16LE(34);
  if (!channels || !sampleRate || !byteRate || !blockAlign || !bitsPerSample) return null;

  let offset = 12;
  let dataStart = -1;
  let dataSize = 0;
  while (offset + 8 <= raw.length) {
    const id = raw.toString('ascii', offset, offset + 4);
    const size = raw.readUInt32LE(offset + 4);
    offset += 8;
    if (id === 'data') {
      dataStart = offset;
      dataSize = Math.min(size, raw.length - offset);
      break;
    }
    offset += size + (size % 2);
  }
  if (dataStart < 0 || dataSize <= 0) return null;

  const maxPayload = Math.max(blockAlign, Math.floor((maxChunkBytes - 44) / blockAlign) * blockAlign);
  const chunks: WavChunk[] = [];
  let cursor = 0;
  while (cursor < dataSize) {
    const sliceLen = Math.min(maxPayload, dataSize - cursor);
    const out = Buffer.allocUnsafe(44 + sliceLen);
    out.write('RIFF', 0, 'ascii');
    out.writeUInt32LE(36 + sliceLen, 4);
    out.write('WAVE', 8, 'ascii');
    out.write('fmt ', 12, 'ascii');
    out.writeUInt32LE(16, 16);
    out.writeUInt16LE(1, 20);
    out.writeUInt16LE(channels, 22);
    out.writeUInt32LE(sampleRate, 24);
    out.writeUInt32LE(byteRate, 28);
    out.writeUInt16LE(blockAlign, 32);
    out.writeUInt16LE(bitsPerSample, 34);
    out.write('data', 36, 'ascii');
    out.writeUInt32LE(sliceLen, 40);
    raw.copy(out, 44, dataStart + cursor, dataStart + cursor + sliceLen);
    chunks.push({
      buffer: out,
      offsetSeconds: cursor / byteRate,
      durationSeconds: sliceLen / byteRate,
    });
    cursor += sliceLen;
  }
  return chunks;
}

@Injectable()
export class RemoteTranscriptionService {
  constructor(private readonly providers: ProvidersRepository) {}

  async transcribe(options: {
    path: string;
    providerId?: string | null;
    credentialId?: string | null;
    model?: string | null;
    language?: string;
    wordTimestamps?: boolean;
  }): Promise<RemoteTranscriptionResult> {
    if (!options.providerId || !options.model?.trim()) throw new BadRequestException('Configure a transcription provider and model in Console.');
    const provider = await this.providers.findById(options.providerId);
    if (!provider || provider.configurationRequired)
      throw new BadRequestException('The selected transcription provider is unavailable or requires configuration.');
    const credential = options.credentialId ? provider.credentials?.find((entry) => entry.id === options.credentialId) : undefined;
    if (options.credentialId && !credential?.apiKey)
      throw new BadRequestException('The selected transcription credential no longer exists. Select it again in Console.');
    if (!options.credentialId && provider.credentials?.length && !provider.apiKey && !provider.authFields?.some((field) => field.value))
      throw new BadRequestException('Select an explicit transcription credential in Console.');

    const size = (await stat(options.path)).size;
    if (!size) throw new BadRequestException('Remote transcription accepts non-empty files up to 25 MiB.');
    const ext = extname(options.path).toLowerCase();
    if (!supportedExtensions.has(ext))
      throw new BadRequestException('Unsupported remote transcription format. Use flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav or webm.');

    const auth = this.prepareAuth(provider, credential?.apiKey, Boolean(options.credentialId));
    const fileBytes = await readFile(options.path);

    if (size > REMOTE_TRANSCRIPTION_MAX_BYTES) {
      if (ext !== '.wav') {
        throw new BadRequestException('Remote transcription accepts non-empty files up to 25 MiB.');
      }
      const chunks = sliceWavBufferIntoChunks(fileBytes);
      if (!chunks || chunks.length === 0) {
        throw new BadRequestException('Remote transcription accepts non-empty files up to 25 MiB.');
      }
      return this.transcribeWavChunks(chunks, {
        fileName: basename(options.path),
        model: options.model.trim(),
        language: options.language,
        wordTimestamps: options.wordTimestamps ?? true,
        auth,
      });
    }

    return this.transcribeSingleBuffer(fileBytes, {
      fileName: basename(options.path),
      model: options.model.trim(),
      language: options.language,
      wordTimestamps: options.wordTimestamps ?? false,
      auth,
    });
  }

  private prepareAuth(
    provider: { baseUrl: string; apiKey?: string | null; authFields?: Array<{ name: string; value: string; prefix?: string | null; target: string }> | null },
    credentialApiKey: string | undefined,
    hasExplicitCredential: boolean,
  ) {
    const url = parseTranscriptionEndpoint(provider.baseUrl);
    const headers = new Headers();
    const bodyAuthFields: Array<{ name: string; value: string }> = [];
    const authFields = hasExplicitCredential ? [] : (provider.authFields ?? []);
    const apiKey = credentialApiKey ?? provider.apiKey;
    if (!authFields.length && apiKey) headers.set('Authorization', `Bearer ${apiKey}`);
    applyAuthFields(authFields, headers, url, bodyAuthFields);
    return { url, headers, bodyAuthFields };
  }

  private async transcribeWavChunks(
    chunks: WavChunk[],
    options: {
      fileName: string;
      model: string;
      language?: string;
      wordTimestamps: boolean;
      auth: ReturnType<RemoteTranscriptionService['prepareAuth']>;
    },
  ): Promise<RemoteTranscriptionResult> {
    const texts: string[] = [];
    const segments: RemoteTranscriptionSegment[] = [];
    const words: RemoteWordTiming[] = [];
    let language: string | null = options.language ?? null;
    let totalDuration = 0;

    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];
      if (!chunk) continue;
      const part = await this.transcribeSingleBuffer(chunk.buffer, {
        fileName: `chunk-${index}-${options.fileName}`,
        model: options.model,
        language: options.language,
        wordTimestamps: options.wordTimestamps,
        auth: options.auth,
      });
      if (part.transcript) texts.push(part.transcript);
      if (!language && part.language) language = part.language;
      appendOffsetTimings(part.segments, chunk.offsetSeconds, segments);
      appendOffsetTimings(part.words, chunk.offsetSeconds, words);
      totalDuration = Math.max(totalDuration, chunk.offsetSeconds + (part.durationSeconds ?? chunk.durationSeconds));
    }

    return {
      transcript: texts.join(' ').trim(),
      language,
      durationSeconds: Number(totalDuration.toFixed(3)),
      segments,
      words,
    };
  }

  private async transcribeSingleBuffer(
    bytes: Buffer,
    options: {
      fileName: string;
      model: string;
      language?: string;
      wordTimestamps: boolean;
      auth: ReturnType<RemoteTranscriptionService['prepareAuth']>;
    },
  ): Promise<RemoteTranscriptionResult> {
    if (options.wordTimestamps) {
      try {
        return await this.sendTranscriptionRequest(bytes, { ...options, verbose: true });
      } catch (error) {
        if (error instanceof BadRequestException && /HTTP (400|422)\b/.test(error.message)) {
          return this.sendTranscriptionRequest(bytes, { ...options, verbose: false });
        }
        throw error;
      }
    }
    return this.sendTranscriptionRequest(bytes, { ...options, verbose: false });
  }

  private async sendTranscriptionRequest(
    bytes: Buffer,
    options: {
      fileName: string;
      model: string;
      language?: string;
      verbose: boolean;
      auth: ReturnType<RemoteTranscriptionService['prepareAuth']>;
    },
  ): Promise<RemoteTranscriptionResult> {
    const form = buildTranscriptionForm(bytes, options);
    try {
      const response = await fetch(options.auth.url, {
        method: 'POST',
        headers: options.auth.headers,
        body: form,
        signal: AbortSignal.timeout(120_000),
        redirect: 'error',
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new BadRequestException(`Remote transcription failed (HTTP ${response.status}). Check the configured model, credentials and file limits.`);
      }
      const raw = await readBoundedResponseText(response, 4 * 1024 * 1024);
      return parseRemoteTranscriptionJson(raw, options.language);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Remote transcription could not complete. Check the provider connection and its audio transcription support.');
    }
  }
}

function parseTranscriptionEndpoint(baseUrl: string): URL {
  try {
    const url = new URL(`${baseUrl.replace(/\/+$/, '')}/audio/transcriptions`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    return url;
  } catch {
    throw new BadRequestException('The transcription provider URL is invalid.');
  }
}

const RESERVED_FORM_FIELDS = new Set(['model', 'file', 'language', 'response_format', 'timestamp_granularities[]']);

function applyAuthFields(
  authFields: Array<{ name: string; value: string; prefix?: string | null; target: string }>,
  headers: Headers,
  url: URL,
  bodyAuthFields: Array<{ name: string; value: string }>,
): void {
  try {
    for (const field of authFields) {
      const value = `${field.prefix ?? ''}${field.value}`;
      if (field.target === 'header') headers.set(field.name, value);
      if (field.target === 'query') url.searchParams.set(field.name, value);
      if (field.target === 'body') {
        if (RESERVED_FORM_FIELDS.has(field.name)) {
          throw new BadRequestException('Transcription authentication fields cannot replace request fields.');
        }
        bodyAuthFields.push({ name: field.name, value });
      }
    }
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('The transcription provider authentication configuration is invalid.');
  }
}

function appendOffsetTimings(
  source: readonly { start: number; end: number; text: string }[],
  offsetSeconds: number,
  target: Array<{ start: number; end: number; text: string }>,
): void {
  for (const item of source) {
    target.push({
      start: Number((item.start + offsetSeconds).toFixed(3)),
      end: Number((item.end + offsetSeconds).toFixed(3)),
      text: item.text,
    });
  }
}

function buildTranscriptionForm(
  bytes: Buffer,
  options: {
    fileName: string;
    model: string;
    language?: string;
    verbose: boolean;
    auth: { bodyAuthFields: Array<{ name: string; value: string }> };
  },
): FormData {
  const form = new FormData();
  form.set('model', options.model);
  form.set('file', new Blob([new Uint8Array(bytes)]), options.fileName);
  if (options.language) form.set('language', options.language);
  if (options.verbose) {
    form.set('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    form.append('timestamp_granularities[]', 'segment');
  }
  for (const field of options.auth.bodyAuthFields) form.set(field.name, field.value);
  return form;
}

async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    totalBytes += chunk.value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(chunk.value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseRemoteTranscriptionJson(raw: string, fallbackLanguage?: string): RemoteTranscriptionResult {
  const parsed = JSON.parse(raw) as {
    text?: unknown;
    language?: unknown;
    duration?: unknown;
    segments?: Array<{ start?: number; end?: number; text?: string }>;
    words?: Array<{ start?: number; end?: number; word?: string; text?: string }>;
  };
  if (typeof parsed.text !== 'string') throw new Error();
  const segments: RemoteTranscriptionSegment[] = (parsed.segments ?? []).flatMap((seg) =>
    typeof seg.text === 'string' && typeof seg.start === 'number' && typeof seg.end === 'number'
      ? [{ start: seg.start, end: seg.end, text: seg.text.trim() }]
      : [],
  );
  const words: RemoteWordTiming[] = (parsed.words ?? []).flatMap((entry) => {
    const text = String(entry.word ?? entry.text ?? '').trim();
    return text && typeof entry.start === 'number' && typeof entry.end === 'number' ? [{ start: entry.start, end: entry.end, text }] : [];
  });
  return {
    transcript: parsed.text.trim(),
    language: typeof parsed.language === 'string' ? parsed.language : (fallbackLanguage ?? null),
    durationSeconds: typeof parsed.duration === 'number' && Number.isFinite(parsed.duration) ? parsed.duration : null,
    segments,
    words,
  };
}
