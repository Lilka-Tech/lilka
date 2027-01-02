import { readFile, rm } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import type { DotAgentsAudioClient } from '@/shared/dotagents-sdk';

export interface HandoffTtsResult {
  readonly audioBase64: string | null;
  readonly mimeType: string | null;
  readonly speakLocallyText: string | null;
  readonly aborted?: boolean;
  readonly model?: string | null;
  readonly provider?: string | null;
}

export interface HandoffTtsOptions {
  readonly audioClient?: DotAgentsAudioClient | null;
  readonly voice?: string;
  readonly language?: string | null;
  readonly signal?: AbortSignal;
}

const ABORTED_RESULT: HandoffTtsResult = { audioBase64: null, mimeType: null, speakLocallyText: null, aborted: true };
const EMPTY_RESULT: HandoffTtsResult = { audioBase64: null, mimeType: null, speakLocallyText: null };

function localFallbackResult(conciseText: string): HandoffTtsResult {
  return { audioBase64: null, mimeType: null, speakLocallyText: conciseText };
}

function clampSpokenFeedback(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const sentences = (cleaned.match(/[^.!?]+[.!?]?/g) ?? [cleaned]).map((part) => part.trim()).filter(Boolean);
  return sentences.slice(0, 2).join(' ').slice(0, 320);
}

function buildSpeechRequest(conciseText: string, options: HandoffTtsOptions) {
  return {
    text: conciseText,
    format: 'mp3' as const,
    ...(options.voice ? { voice: options.voice } : {}),
    ...(options.language ? { language: options.language } : {}),
    signal: options.signal,
  };
}

@Injectable()
export class HandoffTtsAdapter {
  synthesize(text: string, options?: HandoffTtsOptions): Promise<HandoffTtsResult> {
    if (options?.signal?.aborted) return Promise.resolve(ABORTED_RESULT);
    const conciseText = clampSpokenFeedback(text);
    if (!conciseText) return Promise.resolve(EMPTY_RESULT);

    const client = options?.audioClient;
    return client ? this.synthesizeWithClient(client, conciseText, options) : Promise.resolve(localFallbackResult(conciseText));
  }

  private async synthesizeWithClient(client: DotAgentsAudioClient, conciseText: string, options: HandoffTtsOptions): Promise<HandoffTtsResult> {
    let generatedPath: string | null = null;
    try {
      const result = await client.generateSpeech(buildSpeechRequest(conciseText, options));
      generatedPath = result.audio.path;
      const bytes = await readFile(generatedPath);
      if (options.signal?.aborted) return ABORTED_RESULT;

      return {
        audioBase64: bytes.toString('base64'),
        mimeType: result.audio.mimeType || 'audio/mpeg',
        speakLocallyText: null,
        model: result.model,
        provider: result.provider,
      };
    } catch {
      return options.signal?.aborted ? ABORTED_RESULT : localFallbackResult(conciseText);
    } finally {
      if (generatedPath) await rm(generatedPath, { force: true }).catch(() => {});
    }
  }
}
