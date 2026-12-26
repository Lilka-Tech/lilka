import { Injectable } from '@nestjs/common';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import type { AmbientCaptureConfig, CleanupMode } from '@/shared/models/ambient-capture.schema';
import { CLEANUP_INSTRUCTIONS, evaluateCleanupRejection, tidyCleanupOutput } from '../../domain/cleanup/cleanup-safety-guard';
import { applyVocabularyAndReplacements } from '../../domain/cleanup/deterministic-cleanup';
import { loadAmbientNativeAddon } from '../../outbound/ambient-native.loader';

export type CleanupExecutionProfile = 'raw' | 'deterministic' | 'apple_intelligence' | 'catalog_model';

export interface TranscriptCleanupRequest {
  text: string;
  config: AmbientCaptureConfig;
  language?: string | null;
  raw?: boolean;
  budget?: 'dictation' | 'batch';
}

export interface TranscriptCleanupResult {
  text: string;
  stage1Text: string;
  profile: CleanupExecutionProfile;
  model: string | null;
  latencyMs: number;
  fallbackReason: string | null;
}

const DICTATION_CLEANUP_TIMEOUT_MS = 4_500;
const BATCH_CLEANUP_TIMEOUT_MS = 10_000;

@Injectable()
export class TranscriptCleanupService {
  constructor(private readonly contextFactory: DotAgentsRuntimeContextFactory) {}

  beginWarmth(): void {
    const addon = loadAmbientNativeAddon();
    if (!addon) return;
    try {
      addon.beginAppleIntelligenceWarmth(CLEANUP_INSTRUCTIONS);
    } catch {
      // Best-effort prewarm; dictation still works synchronously.
    }
  }

  endWarmth(): void {
    const addon = loadAmbientNativeAddon();
    if (!addon) return;
    try {
      addon.endAppleIntelligenceWarmth();
    } catch {
      // Ignore cleanup errors on shutdown.
    }
  }

  async clean(request: TranscriptCleanupRequest): Promise<TranscriptCleanupResult> {
    const startedAt = Date.now();
    const rawTrimmed = request.text.trim();
    if (!rawTrimmed || request.raw) {
      return {
        text: rawTrimmed,
        stage1Text: rawTrimmed,
        profile: 'raw',
        model: null,
        latencyMs: Date.now() - startedAt,
        fallbackReason: null,
      };
    }

    const stage1 = applyVocabularyAndReplacements(rawTrimmed, {
      vocabulary: request.config.vocabulary,
      replacements: request.config.replacements,
      removeFillerWords: request.config.removeFillerWords,
      language: request.language,
    });

    const wordCount = stage1.split(/\s+/).filter(Boolean).length;
    if (request.config.cleanupMode === 'off' || (request.config.cleanupSkipUnderWords > 0 && wordCount < request.config.cleanupSkipUnderWords)) {
      return {
        text: stage1,
        stage1Text: stage1,
        profile: 'deterministic',
        model: null,
        latencyMs: Date.now() - startedAt,
        fallbackReason: null,
      };
    }

    const timeoutMs = request.budget === 'batch' ? BATCH_CLEANUP_TIMEOUT_MS : DICTATION_CLEANUP_TIMEOUT_MS;
    const candidate = await this.invokeLlmBackend(request.config.cleanupMode, stage1, timeoutMs);
    if (!candidate.output) {
      return {
        text: stage1,
        stage1Text: stage1,
        profile: 'deterministic',
        model: candidate.model,
        latencyMs: Date.now() - startedAt,
        fallbackReason: candidate.fallbackReason,
      };
    }

    const cleaned = tidyCleanupOutput(candidate.output, stage1);
    const rejection = evaluateCleanupRejection(stage1, cleaned);
    if (rejection) {
      return {
        text: stage1,
        stage1Text: stage1,
        profile: 'deterministic',
        model: candidate.model,
        latencyMs: Date.now() - startedAt,
        fallbackReason: `guard:${rejection}`,
      };
    }

    return {
      text: cleaned,
      stage1Text: stage1,
      profile: candidate.profile,
      model: candidate.model,
      latencyMs: Date.now() - startedAt,
      fallbackReason: null,
    };
  }

  private async invokeLlmBackend(
    mode: CleanupMode,
    input: string,
    timeoutMs: number,
  ): Promise<{
    output: string | null;
    profile: 'apple_intelligence' | 'catalog_model';
    model: string | null;
    fallbackReason: string | null;
  }> {
    if (mode === 'apple_intelligence') {
      return this.runAppleIntelligence(input, timeoutMs);
    }
    if (mode === 'catalog_model') {
      return this.runCatalogModel(input, timeoutMs);
    }

    // Auto mode: prefer explicit catalog `transcriptCleanup` slot when configured;
    // otherwise use on-device Apple Intelligence when available.
    const catalog = await this.runCatalogModel(input, timeoutMs);
    if (catalog.output) return catalog;
    if (catalog.fallbackReason !== 'catalog_model_unconfigured') {
      const appleFallback = this.runAppleIntelligence(input, timeoutMs);
      if (appleFallback.output) return appleFallback;
      return catalog;
    }
    return this.runAppleIntelligence(input, timeoutMs);
  }

  private runAppleIntelligence(
    input: string,
    timeoutMs: number,
  ): {
    output: string | null;
    profile: 'apple_intelligence';
    model: string | null;
    fallbackReason: string | null;
  } {
    const addon = loadAmbientNativeAddon();
    if (!addon) {
      return { output: null, profile: 'apple_intelligence', model: null, fallbackReason: 'native_addon_unavailable' };
    }
    try {
      const avail = JSON.parse(addon.appleIntelligenceAvailabilityJson()) as { available?: boolean; code?: string };
      if (!avail.available) {
        return {
          output: null,
          profile: 'apple_intelligence',
          model: 'apple/foundation-models',
          fallbackReason: `apple_unavailable:${avail.code ?? 'unknown'}`,
        };
      }
      const output = addon.cleanTranscriptAppleIntelligence(CLEANUP_INSTRUCTIONS, input, 0.2, timeoutMs);
      return {
        output: output.trim() || null,
        profile: 'apple_intelligence',
        model: 'apple/foundation-models',
        fallbackReason: output.trim() ? null : 'apple_empty_output',
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        output: null,
        profile: 'apple_intelligence',
        model: 'apple/foundation-models',
        fallbackReason: `apple_error:${msg.slice(0, 120)}`,
      };
    }
  }

  private async runCatalogModel(
    input: string,
    timeoutMs: number,
  ): Promise<{
    output: string | null;
    profile: 'catalog_model';
    model: string | null;
    fallbackReason: string | null;
  }> {
    const signal = AbortSignal.timeout(timeoutMs);
    const resolved = await this.contextFactory.resolveGlobalTextClient('transcriptCleanup', 'text_generation', { signal }).catch(() => null);
    if (!resolved) {
      return { output: null, profile: 'catalog_model', model: null, fallbackReason: 'catalog_model_unconfigured' };
    }
    const modelLabel = `${resolved.providerName}/${resolved.modelName}`;
    try {
      const response = await resolved.client.generateText({
        system: CLEANUP_INSTRUCTIONS,
        prompt: input,
        temperature: 0.2,
        maxOutputTokens: Math.min(2048, Math.max(256, Math.ceil(input.length * 1.4))),
        signal,
      });
      const out = response.text?.trim() ?? '';
      return {
        output: out || null,
        profile: 'catalog_model',
        model: modelLabel,
        fallbackReason: out ? null : 'catalog_empty_output',
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        output: null,
        profile: 'catalog_model',
        model: modelLabel,
        fallbackReason: `catalog_error:${msg.slice(0, 120)}`,
      };
    }
  }
}
