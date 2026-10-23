import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';

export const REMOTE_TRANSCRIPTION_MAX_BYTES = 25 * 1024 * 1024;
const supportedExtensions = new Set(['.flac', '.mp3', '.mp4', '.mpeg', '.mpga', '.m4a', '.ogg', '.wav', '.webm']);

@Injectable()
export class RemoteTranscriptionService {
  constructor(private readonly providers: ProvidersRepository) {}

  async transcribe(options: { path: string; providerId?: string | null; credentialId?: string | null; model?: string | null; language?: string }) {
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
    if (!size || size > REMOTE_TRANSCRIPTION_MAX_BYTES) throw new BadRequestException('Remote transcription accepts non-empty files up to 25 MiB.');
    if (!supportedExtensions.has(extname(options.path).toLowerCase()))
      throw new BadRequestException('Unsupported remote transcription format. Use flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav or webm.');
    const form = new FormData();
    form.set('model', options.model.trim());
    form.set('file', new Blob([await readFile(options.path)]), basename(options.path));
    if (options.language) form.set('language', options.language);
    const headers = new Headers();
    let url: URL;
    try {
      url = new URL(`${provider.baseUrl.replace(/\/+$/, '')}/audio/transcriptions`);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch {
      throw new BadRequestException('The transcription provider URL is invalid.');
    }
    const authFields = options.credentialId ? [] : (provider.authFields ?? []);
    const apiKey = credential?.apiKey ?? provider.apiKey;
    if (!authFields.length && apiKey) headers.set('Authorization', `Bearer ${apiKey}`);
    try {
      for (const field of authFields) {
        const value = `${field.prefix ?? ''}${field.value}`;
        if (field.target === 'header') headers.set(field.name, value);
        if (field.target === 'query') url.searchParams.set(field.name, value);
        if (field.target === 'body') {
          if (['model', 'file', 'language', 'response_format'].includes(field.name))
            throw new BadRequestException('Transcription authentication fields cannot replace request fields.');
          form.set(field.name, value);
        }
      }
    } catch {
      throw new BadRequestException('The transcription provider authentication configuration is invalid.');
    }
    try {
      const response = await fetch(url, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(120_000), redirect: 'error' });
      if (!response.ok) {
        await response.body?.cancel();
        throw new BadRequestException(`Remote transcription failed (HTTP ${response.status}). Check the configured model, credentials and file limits.`);
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 4 * 1024 * 1024) {
          await reader.cancel();
          throw new Error();
        }
        chunks.push(chunk.value);
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      const parsed = JSON.parse(raw) as {
        text?: unknown;
        language?: unknown;
        duration?: unknown;
        segments?: Array<{ start?: number; end?: number; text?: string }>;
      };
      if (typeof parsed.text !== 'string') throw new Error();
      return {
        transcript: parsed.text.trim(),
        language: typeof parsed.language === 'string' ? parsed.language : (options.language ?? null),
        durationSeconds: typeof parsed.duration === 'number' && Number.isFinite(parsed.duration) ? parsed.duration : null,
        segments: Array.isArray(parsed.segments)
          ? parsed.segments
              .filter((segment) => typeof segment.text === 'string' && Number.isFinite(segment.start) && Number.isFinite(segment.end))
              .map((segment) => ({ start: segment.start!, end: segment.end!, text: segment.text!.trim() }))
          : [],
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Remote transcription could not complete. Check the provider connection and its audio transcription support.');
    }
  }
}
