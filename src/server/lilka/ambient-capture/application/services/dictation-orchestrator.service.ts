import { randomUUID } from 'node:crypto';
import { chmod, mkdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { TranscriptionService, type WhisperModel } from '@/server/lilka/tools/application/services/transcription.service';
import type { DictationHistoryEntity } from '../../domain/entities/dictation-history.entity';
import { AmbientCaptureRepository } from '../../domain/repositories/ambient-capture.repository';
import {
  type AmbientNativeAddon,
  loadAmbientNativeAddon,
  type NativeActiveAppContext,
  type NativeMicCaptureSummary,
} from '../../outbound/ambient-native.loader';
import { AmbientEventsService } from './ambient-events.service';
import { AmbientSettingsService } from './ambient-settings.service';
import { TranscriptCleanupService } from './transcript-cleanup.service';

export interface ProcessDictationAudioInput {
  audioPath: string;
  durationMs: number;
  raw?: boolean;
  autoPaste?: boolean;
  appContext?: Partial<NativeActiveAppContext> | null;
  deleteAudioAfter?: boolean;
}

export interface DictationOutcome {
  entry: DictationHistoryEntity;
  pasted: boolean;
  pasteStrategy: string | null;
}

function readActiveAppSafe(addon: AmbientNativeAddon): NativeActiveAppContext | null {
  try {
    return JSON.parse(addon.readActiveAppContextJson()) as NativeActiveAppContext;
  } catch {
    return null;
  }
}

function maybePasteCleanedText(text: string, autoPaste: boolean | undefined, preserveClipboard: boolean): { pasted: boolean; pasteStrategy: string | null } {
  if (!autoPaste || !text) return { pasted: false, pasteStrategy: null };
  const addon = loadAmbientNativeAddon();
  if (!addon) return { pasted: false, pasteStrategy: null };
  try {
    const pasteResult = JSON.parse(addon.pasteTextAtCursorJson(text, preserveClipboard)) as { strategy?: string };
    return { pasted: true, pasteStrategy: pasteResult.strategy ?? 'cmd_v' };
  } catch {
    return { pasted: false, pasteStrategy: null };
  }
}

function normalizeAudioExtension(extension?: string): string {
  const sanitized = (extension ?? '.wav').replace(/[^a-zA-Z0-9.]/g, '') || '.wav';
  return sanitized.startsWith('.') ? sanitized : `.${sanitized}`;
}

function shouldPrewarmCleanup(raw: boolean, mode: string): boolean {
  return !raw && (mode === 'auto' || mode === 'apple_intelligence');
}

@Injectable()
export class DictationOrchestratorService {
  private activeSession: {
    tempAudioPath: string;
    startedAtMs: number;
    raw: boolean;
    appContext: NativeActiveAppContext | null;
  } | null = null;

  constructor(
    private readonly repository: AmbientCaptureRepository,
    private readonly settings: AmbientSettingsService,
    private readonly transcription: TranscriptionService,
    private readonly cleanup: TranscriptCleanupService,
    private readonly contextFactory: DotAgentsRuntimeContextFactory,
    private readonly events: AmbientEventsService,
  ) {}

  isDictating(): boolean {
    return this.activeSession !== null;
  }

  getLiveMicRms(): number {
    if (!this.activeSession) return 0;
    const addon = loadAmbientNativeAddon();
    if (!addon) return 0;
    try {
      return addon.currentMicRms();
    } catch {
      return 0;
    }
  }

  startNativeDictation(options?: { raw?: boolean }): Promise<{ started: true; appName: string | null }> {
    const addon = loadAmbientNativeAddon();
    if (!addon) throw new BadRequestException('Captura nativa de microfone indisponível neste sistema.');
    if (this.activeSession) return Promise.resolve({ started: true, appName: this.activeSession.appContext?.appName ?? null });
    return this.beginNativeDictationSession(addon, Boolean(options?.raw));
  }

  private async beginNativeDictationSession(addon: AmbientNativeAddon, raw: boolean): Promise<{ started: true; appName: string | null }> {
    const config = await this.settings.getConfig();
    const tempAudioPath = await this.allocateTempWavPath('.wav');
    const appContext = readActiveAppSafe(addon);
    if (shouldPrewarmCleanup(raw, config.cleanupMode)) this.cleanup.beginWarmth();

    addon.startMicCapture(tempAudioPath, config.preferredMicDevice ?? null);
    this.activeSession = { tempAudioPath, startedAtMs: Date.now(), raw, appContext };
    const appName = appContext?.appName ?? null;
    this.events.emit({ type: 'ambient.state', state: 'dictating', detail: { raw, appName } });
    return { started: true, appName };
  }

  async cancelNativeDictation(): Promise<{ cancelled: true }> {
    const session = this.activeSession;
    this.activeSession = null;
    this.cleanup.endWarmth();
    const addon = loadAmbientNativeAddon();
    if (addon && session) {
      try {
        addon.stopMicCaptureJson();
      } catch {
        // Ignore stop errors during cancel.
      }
      await unlink(session.tempAudioPath).catch(() => undefined);
    }
    this.events.emit({ type: 'ambient.state', state: 'idle' });
    return { cancelled: true };
  }

  async stopNativeDictation(options?: { autoPaste?: boolean }): Promise<DictationOutcome | null> {
    const session = this.activeSession;
    if (!session) return null;
    this.activeSession = null;
    this.cleanup.endWarmth();

    const addon = loadAmbientNativeAddon();
    if (!addon) {
      await unlink(session.tempAudioPath).catch(() => undefined);
      this.events.emit({ type: 'ambient.state', state: 'idle' });
      return null;
    }

    this.events.emit({ type: 'ambient.state', state: 'processing', detail: { kind: 'dictation' } });
    const summary = await this.stopNativeMicOrCleanup(addon, session.tempAudioPath);
    if (summary.digitalSilence || summary.sampleCount < 1600) {
      await unlink(session.tempAudioPath).catch(() => undefined);
      this.events.emit({ type: 'ambient.state', state: 'idle' });
      return null;
    }

    return this.processDictationAudio({
      audioPath: session.tempAudioPath,
      durationMs: summary.durationMs || Date.now() - session.startedAtMs,
      raw: session.raw,
      autoPaste: options?.autoPaste ?? true,
      appContext: session.appContext,
      deleteAudioAfter: true,
    });
  }

  async processUploadedAudioBuffer(
    audioBuffer: Buffer,
    options?: { extension?: string; durationMs?: number; raw?: boolean; autoPaste?: boolean },
  ): Promise<DictationOutcome> {
    const tempPath = await this.allocateTempWavPath(normalizeAudioExtension(options?.extension));
    await writeFile(tempPath, audioBuffer, { mode: 0o600 });
    await chmod(tempPath, 0o600).catch(() => undefined);
    return this.processDictationAudio({
      audioPath: tempPath,
      durationMs: options?.durationMs ?? 0,
      raw: options?.raw,
      autoPaste: options?.autoPaste ?? false,
      deleteAudioAfter: true,
    });
  }

  async processDictationAudio(input: ProcessDictationAudioInput): Promise<DictationOutcome> {
    try {
      const [config, language] = await Promise.all([this.settings.getConfig(), this.settings.getTranscriptionLanguage()]);
      const transcribed = await this.transcribeWithFallback(input.audioPath, language);
      const rawText = transcribed.text.trim();
      if (!rawText) {
        this.events.emit({ type: 'ambient.state', state: 'idle' });
        return {
          entry: {
            id: '',
            rawText: '',
            processedText: '',
            cleanupProfile: null,
            cleanupModel: null,
            cleanupLatencyMs: null,
            cleanupFallbackReason: null,
            appBundleId: input.appContext?.bundleId ?? null,
            appName: input.appContext?.appName ?? null,
            modelId: transcribed.model,
            providerName: transcribed.provider,
            durationMs: Math.max(0, Math.round(input.durationMs)),
            status: 'saved',
            createdAt: new Date(),
          },
          pasted: false,
          pasteStrategy: null,
        };
      }
      const cleaned = await this.cleanup.clean({
        text: rawText,
        config,
        language: transcribed.language ?? language,
        raw: input.raw,
        budget: 'dictation',
      });

      const { pasted, pasteStrategy } = maybePasteCleanedText(cleaned.text, input.autoPaste, config.preserveClipboard);
      const entry = await this.repository.saveDictation({
        rawText,
        processedText: cleaned.text,
        cleanupProfile: cleaned.profile,
        cleanupModel: cleaned.model,
        cleanupLatencyMs: cleaned.latencyMs,
        cleanupFallbackReason: cleaned.fallbackReason,
        appBundleId: input.appContext?.bundleId ?? null,
        appName: input.appContext?.appName ?? null,
        modelId: transcribed.model,
        providerName: transcribed.provider,
        durationMs: Math.max(0, Math.round(input.durationMs)),
        status: pasted ? 'pasted' : 'saved',
      });

      this.events.emit({
        type: 'dictation.completed',
        id: entry.id,
        text: entry.processedText,
        rawText: entry.rawText,
        cleanupProfile: cleaned.profile,
        cleanupLatencyMs: cleaned.latencyMs,
        pasted,
      });
      this.events.emit({ type: 'ambient.state', state: 'idle' });
      return { entry, pasted, pasteStrategy };
    } finally {
      if (input.deleteAudioAfter !== false) await unlink(input.audioPath).catch(() => undefined);
    }
  }

  async pasteLastDictation(): Promise<{ pasted: boolean; text: string | null }> {
    const latest = await this.repository.findLatestDictation();
    if (!latest?.processedText) return { pasted: false, text: null };
    const config = await this.settings.getConfig();
    const { pasted } = maybePasteCleanedText(latest.processedText, true, config.preserveClipboard);
    return { pasted, text: latest.processedText };
  }

  private async allocateTempWavPath(extension: string): Promise<string> {
    const tempDir = join(tmpdir(), 'lilka-dictation');
    await mkdir(tempDir, { recursive: true, mode: 0o700 });
    return join(tempDir, `${Date.now()}-${randomUUID()}${extension}`);
  }

  private async stopNativeMicOrCleanup(addon: AmbientNativeAddon, tempAudioPath: string): Promise<NativeMicCaptureSummary> {
    try {
      return JSON.parse(addon.stopMicCaptureJson()) as NativeMicCaptureSummary;
    } catch (error) {
      await unlink(tempAudioPath).catch(() => undefined);
      this.events.emit({ type: 'ambient.state', state: 'idle' });
      throw error;
    }
  }

  private async transcribeWithFallback(
    audioPath: string,
    language: string | null,
  ): Promise<{ text: string; language: string | null; model: string | null; provider: string | null }> {
    try {
      const result = await this.transcription.transcribeAudio({ path: audioPath, ...(language ? { language } : {}) });
      return { text: result.transcript, language: result.language, model: result.model, provider: null };
    } catch (primaryError) {
      const installedModel = await this.findInstalledWhisperFallback();
      if (installedModel) {
        const localResult = await this.transcription.transcribeAudio({ path: audioPath, model: installedModel, ...(language ? { language } : {}) });
        return { text: localResult.transcript, language: localResult.language, model: localResult.model, provider: 'whisper-local' };
      }
      const audioClient = await this.contextFactory
        .resolveGlobalTextClient('audioInput', 'audio_input', { signal: AbortSignal.timeout(45_000), mediaRoot: tmpdir() })
        .catch(() => null);
      if (!audioClient) throw primaryError;
      const response = await audioClient.client.generateText({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Transcribe the spoken audio verbatim in its original language. Output only the transcript text without commentary.' },
              { type: 'audio', path: audioPath },
            ],
          },
        ],
      });
      return { text: response.text.trim(), language, model: audioClient.modelName, provider: audioClient.providerName };
    }
  }

  private async findInstalledWhisperFallback(): Promise<WhisperModel | null> {
    const store = this.transcription.models;
    if (!store || typeof store.availablePath !== 'function') return null;
    for (const candidate of ['small', 'medium', 'large-v3', 'tiny'] as const) {
      const found = await store.availablePath(candidate).catch(() => null);
      if (found) return candidate;
    }
    return null;
  }
}
