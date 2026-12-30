import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { AmbientEventsService } from '@/server/lilka/ambient-capture/application/services/ambient-events.service';
import { TranscriptCleanupService } from '@/server/lilka/ambient-capture/application/services/transcript-cleanup.service';
import { applyVocabularyAndReplacements } from '@/server/lilka/ambient-capture/domain/cleanup/deterministic-cleanup';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { TranscriptionService, type WhisperModel } from '@/server/lilka/tools/application/services/transcription.service';
import { DEFAULT_AMBIENT_CAPTURE_CONFIG } from '@/shared/models/ambient-capture.schema';
import type {
  HandoffConfig,
  HandoffOutputMode,
  HandoffOverlayTelemetry,
  HandoffPieceId,
  HandoffPiecePreflightStatus,
  HandoffSessionStatus,
  HandoffTopologySummary,
} from '@/shared/models/handoff.schema';
import { DesktopControlPort, type DesktopHealthProbe } from '../../domain/contracts/desktop-control.port';
import {
  type HandoffActiveApp,
  type HandoffCapabilityVector,
  type HandoffInkMark,
  HandoffModelResolverPort,
  type HandoffOcrBlock,
  type HandoffPlaybookHint,
  type HandoffPrefetchedObservation,
  type HandoffResolvedClients,
  type HandoffTurnHistoryEntry,
  type HandoffTurnPlan,
  type ResolvedGlobalTextClient,
} from '../../domain/contracts/handoff-cognition.port';
import { composeHandoffTopology, recomposeAfterFailure } from '../../domain/engine/handoff-engine-composer';
import { HandoffRepository } from '../../domain/repositories/handoff.repository';
import { CanonicalComposableBrainAdapter, HandoffPieceRuntimeError } from '../../outbound/adapters/canonical-composable-brain.adapter';
import { HandoffTtsAdapter } from '../../outbound/adapters/handoff-tts.adapter';
import { LiveStreamBrainAdapter, LiveTransportError } from '../../outbound/adapters/live-stream-brain.adapter';
import { HandoffConfigService } from './handoff-config.service';
import { HandoffMicroBatchExecutorService, type MicroBatchExecutionResult } from './handoff-micro-batch-executor.service';
import { HandoffModelPreflightService } from './handoff-model-preflight.service';
import { HandoffPlaybookService } from './handoff-playbook.service';
import { HandoffSafetyService, type PendingConfirmationInfo } from './handoff-safety.service';
import { HandoffSessionBusService } from './handoff-session-bus.service';

export const HANDOFF_MODEL_RESOLVER = Symbol('HANDOFF_MODEL_RESOLVER');

export type HandoffServerEvent =
  | {
      readonly type: 'session.state';
      readonly sessionId: string | null;
      readonly status: HandoffSessionStatus;
      readonly outputMode: HandoffOutputMode;
      readonly topology: HandoffTopologySummary;
      readonly managedMcpPid: number | null;
      readonly turnCount: number;
      readonly actionCount: number;
      readonly activeApp?: HandoffActiveApp | null;
      readonly reason?: string;
    }
  | {
      readonly type: 'topology.updated';
      readonly sessionId: string;
      readonly topology: HandoffTopologySummary;
      readonly degradedFrom?: HandoffPieceId;
      readonly reason?: string;
    }
  | {
      readonly type: 'overlay.telemetry';
      readonly sessionId: string;
      readonly telemetry: HandoffOverlayTelemetry;
    }
  | {
      readonly type: 'confirm.request';
      readonly confirmation: PendingConfirmationInfo;
    }
  | {
      readonly type: 'assistant.reply';
      readonly sessionId: string;
      readonly text: string;
      readonly usedPieces: HandoffPieceId[];
      readonly done: boolean;
    }
  | {
      readonly type: 'tts.audio';
      readonly sessionId: string;
      readonly audioBase64: string | null;
      readonly mimeType: string | null;
      readonly speakLocallyText: string | null;
    }
  | {
      readonly type: 'transcript.ready';
      readonly sessionId: string;
      readonly text: string;
      readonly rawText: string;
    }
  | {
      readonly type: 'error';
      readonly sessionId: string | null;
      readonly message: string;
    };

export interface ActiveHandoffSessionSnapshot {
  readonly sessionId: string;
  readonly status: HandoffSessionStatus;
  readonly outputMode: HandoffOutputMode;
  readonly topology: HandoffTopologySummary;
  readonly managedMcpPid: number | null;
  readonly turnCount: number;
  readonly actionCount: number;
  readonly activeApp: HandoffActiveApp | null;
}

export interface HandoffTextInputPayload {
  readonly text: string;
  readonly activeApp?: HandoffActiveApp | null;
  readonly prefetchedObservation?: HandoffPrefetchedObservation | null;
  readonly frameJpegBase64?: string | null;
  readonly frameWidth?: number;
  readonly frameHeight?: number;
  readonly ocrBlocks?: readonly HandoffOcrBlock[];
  readonly inkMarks?: readonly HandoffInkMark[];
}

export interface HandoffTurnOutcome {
  readonly sessionId: string;
  readonly replyText: string;
  readonly executedActions: number;
  readonly topology: HandoffTopologySummary;
  readonly status: HandoffSessionStatus;
  readonly aborted: boolean;
}

interface LiveSessionState {
  sessionId: string;
  status: HandoffSessionStatus;
  outputMode: HandoffOutputMode;
  config: HandoffConfig;
  capabilityVector: HandoffCapabilityVector;
  topology: HandoffTopologySummary;
  clients: HandoffResolvedClients;
  fallbackClients: {
    llm: ResolvedGlobalTextClient[];
    image: ResolvedGlobalTextClient[];
  };
  activeApp: HandoffActiveApp | null;
  latestFrameJpegBase64: string | null;
  latestFrameWidth?: number;
  latestFrameHeight?: number;
  latestSceneDiff: number;
  turnCount: number;
  actionCount: number;
  currentTurnPrompt: string | null;
  currentTurnExecuted: number;
  pendingInterruptedUtterance: { text: string; timestampMs: number } | null;
  history: HandoffTurnHistoryEntry[];
  transcriptLines: string[];
}

interface LoopProgress {
  replyText: string;
  totalExecuted: number;
  aborted: boolean;
}

type HandoffServerEventListener = (event: HandoffServerEvent) => void;

const MAX_DEGRADATION_ATTEMPTS = 6;
const BARGE_IN_COALESCE_WINDOW_MS = 6_000;

const EMPTY_CAPABILITY_BUNDLE: {
  vector: HandoffCapabilityVector;
  clients: HandoffResolvedClients;
  fallbackClients: { llm: ResolvedGlobalTextClient[]; image: ResolvedGlobalTextClient[] };
  preflight: HandoffPiecePreflightStatus[];
  preflightWarnings: string[];
} = {
  vector: {
    llm: false,
    image: false,
    decisions: false,
    voiceStt: false,
    voiceTts: false,
    live: false,
    liveProtocol: null,
  },
  clients: {},
  fallbackClients: { llm: [], image: [] },
  preflight: [],
  preflightWarnings: [],
};

function isSlotDisabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'disabled';
}

function normalizeSlotOverride(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'default' || trimmed === 'inherit' || trimmed === 'disabled') return null;
  return trimmed;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function summarizeBatchSteps(batchOutcome: MicroBatchExecutionResult): {
  actionSummary: string;
  resultSummary: string;
} {
  return {
    actionSummary: batchOutcome.steps.map((s) => `${s.action.kind}(${s.action.label || s.action.elementId || s.action.key || ''})`).join(', '),
    resultSummary: batchOutcome.steps.map((s) => (s.executed ? 'ok' : s.skippedReason || 'skipped')).join('; '),
  };
}

@Injectable()
export class HandoffSessionService {
  private activeSession: LiveSessionState | null = null;
  private readonly listeners = new Set<HandoffServerEventListener>();

  constructor(
    @Inject(HandoffConfigService) private readonly configService: HandoffConfigService,
    @Inject(HandoffRepository) private readonly repository: HandoffRepository,
    @Inject(HandoffSessionBusService) private readonly bus: HandoffSessionBusService,
    @Inject(HandoffSafetyService) private readonly safety: HandoffSafetyService,
    @Inject(HandoffPlaybookService) private readonly playbooks: HandoffPlaybookService,
    @Inject(HandoffMicroBatchExecutorService) private readonly executor: HandoffMicroBatchExecutorService,
    @Inject(DesktopControlPort) private readonly desktop: DesktopControlPort,
    @Inject(CanonicalComposableBrainAdapter) private readonly canonicalBrain: CanonicalComposableBrainAdapter,
    @Inject(LiveStreamBrainAdapter) private readonly liveBrain: LiveStreamBrainAdapter,
    @Inject(HandoffTtsAdapter) private readonly tts: HandoffTtsAdapter,
    @Optional() @Inject(DotAgentsRuntimeContextFactory) private readonly contextFactory?: DotAgentsRuntimeContextFactory,
    @Optional() @Inject(HANDOFF_MODEL_RESOLVER) private readonly customResolver?: HandoffModelResolverPort,
    @Optional() @Inject(TranscriptionService) private readonly transcription?: TranscriptionService,
    @Optional() @Inject(TranscriptCleanupService) _transcriptCleanup?: TranscriptCleanupService,
    @Optional() @Inject(AmbientEventsService) private readonly ambientEvents?: AmbientEventsService,
    @Optional() @Inject(HandoffModelPreflightService) private readonly preflightService?: HandoffModelPreflightService,
  ) {}

  subscribe(listener: HandoffServerEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getActiveSessionSnapshot(): ActiveHandoffSessionSnapshot | null {
    return this.activeSession ? this.toSnapshot(this.activeSession) : null;
  }

  async previewTopology(overrideConfig?: HandoffConfig): Promise<HandoffTopologySummary> {
    const config = overrideConfig ?? (await this.configService.getConfig());
    const resolved = await this.resolveCapabilities(config, { usePreflightCache: false });
    return this.attachPreflightToTopology(composeHandoffTopology(resolved.vector), resolved.preflight, resolved.preflightWarnings);
  }

  async probeDesktopControl(): Promise<DesktopHealthProbe> {
    const config = await this.configService.getConfig();
    this.desktop.configure?.({
      mcpServerId: config.mcpServerId,
      mcpCommandOverride: config.mcpCommandOverride,
    });
    return this.desktop.probeHealth();
  }

  async start(options?: { outputMode?: HandoffOutputMode; activeApp?: HandoffActiveApp | null; title?: string }): Promise<ActiveHandoffSessionSnapshot> {
    if (this.activeSession) await this.stop();

    const config = await this.configService.getConfig();
    this.desktop.configure?.({
      mcpServerId: config.mcpServerId,
      mcpCommandOverride: config.mcpCommandOverride,
    });

    const { vector, clients, fallbackClients, preflight, preflightWarnings } = await this.resolveCapabilities(config, { usePreflightCache: false });
    const topology = this.attachPreflightToTopology(composeHandoffTopology(vector), preflight, preflightWarnings);
    const outputMode = options?.outputMode ?? config.outputMode;
    const status: HandoffSessionStatus = topology.ready ? 'ready' : 'error';

    const entity = await this.repository.createSession({
      title: options?.title?.trim() || 'Handoff Session',
      topologyId: topology.topologyId,
      activePiecesJson: JSON.stringify(topology.activePieces),
      outputMode,
      status,
      turnCount: 0,
      actionCount: 0,
      transcriptSummary: '',
      timelineJson: '[]',
    });

    const state: LiveSessionState = {
      sessionId: entity.id,
      status,
      outputMode,
      config,
      capabilityVector: vector,
      topology,
      clients,
      fallbackClients,
      activeApp: options?.activeApp ?? null,
      latestFrameJpegBase64: null,
      latestSceneDiff: 0,
      turnCount: 0,
      actionCount: 0,
      currentTurnPrompt: null,
      currentTurnExecuted: 0,
      pendingInterruptedUtterance: null,
      history: [],
      transcriptLines: [],
    };
    this.activeSession = state;

    if (preflight.length > 0) {
      this.bus.publish(state.sessionId, 'preflight_completed', {
        topologyId: topology.topologyId,
        pieces: preflight.map((p) => ({
          piece: p.piece,
          available: p.available,
          model: p.modelLabel,
          latencyMs: p.latencyMs,
          ...(p.reason ? { reason: p.reason } : {}),
        })),
      });
    }

    this.bus.publish(state.sessionId, 'session_started', {
      topologyId: topology.topologyId,
      outputMode,
      activePieces: topology.activePieces,
    });
    // Pre-warm the desktop MCP process in background so the first voice turn pays 0ms spawn latency.
    void this.desktop.listApps({ signal: AbortSignal.timeout(4_000) }).catch(() => []);
    this.emitSessionState(state);
    return this.toSnapshot(state);
  }

  async stop(): Promise<{ stopped: boolean; sessionId: string | null }> {
    const state = this.activeSession;
    if (!state) return { stopped: false, sessionId: null };

    const sessionId = state.sessionId;
    this.activeSession = null;

    this.safety.cancelSessionConfirmations(sessionId);
    this.bus.abortActiveTurn(sessionId, 'session_stopped');
    this.liveBrain.closeSession(sessionId);

    state.status = 'completed';
    this.bus.publish(sessionId, 'session_stopped', {
      turnCount: state.turnCount,
      actionCount: state.actionCount,
    });

    await this.repository.updateSession(sessionId, {
      status: 'completed',
      topologyId: state.topology.topologyId,
      activePiecesJson: JSON.stringify(state.topology.activePieces),
      outputMode: state.outputMode,
      turnCount: state.turnCount,
      actionCount: state.actionCount,
      transcriptSummary: state.transcriptLines.slice(-30).join('\n').slice(0, 4000),
      timelineJson: JSON.stringify(this.bus.getTimeline(sessionId)),
      endedAt: new Date(),
    });
    await this.repository.pruneExpiredSessions(state.config.sessionRetentionDays).catch(() => 0);

    this.emit({
      type: 'overlay.telemetry',
      sessionId,
      telemetry: { kind: 'clear', tone: 'paused' },
    });
    this.emitSessionState(state);
    this.bus.clearSession(sessionId);

    return { stopped: true, sessionId };
  }

  pause(reason?: string): ActiveHandoffSessionSnapshot | null {
    const state = this.activeSession;
    if (!state) return null;
    this.bus.abortActiveTurn(state.sessionId, reason || 'paused');
    this.safety.cancelSessionConfirmations(state.sessionId);
    this.liveBrain.cancelActiveTurn(state.sessionId);
    state.status = 'paused';
    this.bus.publish(state.sessionId, 'session_paused', { reason });
    this.emit({
      type: 'overlay.telemetry',
      sessionId: state.sessionId,
      telemetry: { kind: 'clear', tone: 'paused' },
    });
    this.emitSessionState(state, reason);
    return this.toSnapshot(state);
  }

  resume(): ActiveHandoffSessionSnapshot | null {
    const state = this.activeSession;
    if (!state) return null;
    state.status = state.topology.ready ? 'ready' : 'error';
    this.bus.publish(state.sessionId, 'session_resumed');
    this.emitSessionState(state);
    return this.toSnapshot(state);
  }

  setOutputMode(outputMode: HandoffOutputMode): ActiveHandoffSessionSnapshot | null {
    const state = this.activeSession;
    if (!state) return null;
    state.outputMode = outputMode;
    this.bus.publish(state.sessionId, 'output_mode_changed', { outputMode });
    this.emitSessionState(state);
    return this.toSnapshot(state);
  }

  handleSceneChanged(input: {
    readonly frameSeq: number;
    readonly sceneDiff: number;
    readonly settledMs: number;
    readonly frameJpegBase64?: string | null;
    readonly frameWidth?: number;
    readonly frameHeight?: number;
    readonly activeApp?: HandoffActiveApp | null;
  }): void {
    const state = this.activeSession;
    if (!state) return;
    state.latestSceneDiff = input.sceneDiff;
    if (input.frameJpegBase64) {
      state.latestFrameJpegBase64 = input.frameJpegBase64;
      state.latestFrameWidth = input.frameWidth;
      state.latestFrameHeight = input.frameHeight;
    }
    if (input.activeApp !== undefined) state.activeApp = input.activeApp;
    this.bus.publish(state.sessionId, 'screen_scene_changed', {
      frameSeq: input.frameSeq,
      sceneDiff: input.sceneDiff,
      settledMs: input.settledMs,
    });
  }

  handleHumanInterrupt(source: 'mouse' | 'escape' | 'hotkey' | 'barge_in' | 'ui_stop', timestampMs = Date.now()): void {
    const state = this.activeSession;
    if (!state) return;
    if (source === 'barge_in' && state.currentTurnPrompt && state.currentTurnExecuted === 0) {
      state.pendingInterruptedUtterance = { text: state.currentTurnPrompt, timestampMs };
    } else if (source !== 'barge_in') {
      state.pendingInterruptedUtterance = null;
    }
    this.bus.triggerHumanInterrupt(state.sessionId, source, timestampMs);
    this.safety.cancelSessionConfirmations(state.sessionId);
    this.liveBrain.cancelActiveTurn(state.sessionId);
    state.status = source === 'barge_in' ? 'listening' : 'paused';
    this.emit({
      type: 'overlay.telemetry',
      sessionId: state.sessionId,
      telemetry: { kind: 'clear', tone: 'paused' },
    });
    this.emitSessionState(state, `human_interrupt:${source}`);
  }

  handleConfirmDecision(confirmationId: string, approved: boolean): boolean {
    const resolved = this.safety.resolveConfirmation(confirmationId, approved);
    if (resolved && this.activeSession) {
      this.bus.publish(this.activeSession.sessionId, 'confirmation_resolved', {
        confirmationId,
        approved,
      });
    }
    return resolved;
  }

  handleAudioChunk(input: { readonly pcm16Base64: string; readonly sampleRate?: number; readonly speechEnd?: boolean }): boolean {
    const state = this.activeSession;
    if (!state) return false;
    if (state.status === 'acting' || state.status === 'thinking') this.handleHumanInterrupt('barge_in');
    return this.liveBrain.streamAudioChunk(state.sessionId, input.pcm16Base64, input.sampleRate ?? 16_000);
  }

  async handleAudioFile(input: {
    readonly audioPath: string;
    readonly durationMs?: number;
    readonly activeApp?: HandoffActiveApp | null;
    readonly frameJpegBase64?: string | null;
    readonly frameWidth?: number;
    readonly frameHeight?: number;
  }): Promise<HandoffTurnOutcome> {
    const state = this.activeSession ?? (await this.ensureActiveSession(input.activeApp));
    if (!this.transcription && !this.contextFactory) throw new Error('TranscriptionService is unavailable for audio input.');

    state.status = 'listening';
    this.emitSessionState(state);

    const sttStartedAt = Date.now();
    // Speculatively prefetch running apps + active app AX tree IN PARALLEL with STT
    // so planning starts with 0ms desktop observation latency the instant speech finishes!
    const targetAppForPrefetch = input.activeApp ?? state.activeApp;
    const prefetchPromise = this.prefetchDesktopObservation(targetAppForPrefetch);

    let rawText = '';
    let language: string | null = null;
    try {
      language = await this.configService.getTranscriptionLanguage();
      rawText = (await this.transcribeAudioWithFallback(input.audioPath, language)).trim();
    } finally {
      const resolvedAudio = path.resolve(input.audioPath);
      const resolvedTmp = path.resolve(tmpdir());
      if (resolvedAudio.startsWith(`${resolvedTmp}${path.sep}`)) {
        await unlink(resolvedAudio).catch(() => undefined);
      }
    }
    const sttMs = Date.now() - sttStartedAt;

    const cleanupStartedAt = Date.now();
    const finalText = await this.cleanSpokenTranscript(rawText, language);
    const cleanupMs = Date.now() - cleanupStartedAt;
    const prefetchedObservation = await prefetchPromise.catch(() => null);

    this.bus.publish(state.sessionId, 'user_utterance_final', {
      rawText,
      finalText,
      durationMs: input.durationMs ?? 0,
      sttMs,
      cleanupMs,
    });
    this.emit({
      type: 'transcript.ready',
      sessionId: state.sessionId,
      text: finalText,
      rawText,
    });

    if (!finalText) {
      state.status = 'ready';
      this.emitSessionState(state);
      return {
        sessionId: state.sessionId,
        replyText: '',
        executedActions: 0,
        topology: state.topology,
        status: state.status,
        aborted: false,
      };
    }

    return this.handleTextInput({
      text: finalText,
      activeApp: input.activeApp,
      prefetchedObservation,
      frameJpegBase64: input.frameJpegBase64,
      frameWidth: input.frameWidth,
      frameHeight: input.frameHeight,
    });
  }

  private async prefetchDesktopObservation(activeApp?: HandoffActiveApp | null): Promise<HandoffPrefetchedObservation | null> {
    const signal = AbortSignal.timeout(2_500);
    const appName = activeApp?.appName?.trim();
    const [runningApps, appState] = await Promise.all([
      this.desktop.listApps({ signal }).catch(() => []),
      appName ? this.desktop.getAppState({ app: appName, includeScreenshot: false }, { signal }).catch(() => null) : Promise.resolve(null),
    ]);
    if (runningApps.length === 0 && !appState) return null;
    const runningAppsSummary =
      runningApps.length > 0
        ? `Running apps: ${runningApps
            .slice(0, 16)
            .map((a) => a.name)
            .join(', ')}`
        : '';
    const elements = appState?.elements ?? [];
    const rawText = [runningAppsSummary, appState?.rawText ?? ''].filter(Boolean).join('\n');
    return { runningApps, elements, rawText, ...(appName ? { app: appName } : {}) };
  }

  private async transcribeAudioWithFallback(audioPath: string, language: string | null): Promise<string> {
    let primaryError: unknown = null;
    if (this.transcription) {
      try {
        const result = await this.transcription.transcribeAudio({
          path: audioPath,
          ...(language ? { language } : {}),
        });
        return result.transcript;
      } catch (err) {
        primaryError = err;
        const installedModel = await this.findInstalledWhisperFallback();
        if (installedModel) {
          const localResult = await this.transcription.transcribeAudio({
            path: audioPath,
            model: installedModel,
            ...(language ? { language } : {}),
          });
          return localResult.transcript;
        }
      }
    }

    const audioClient = await this.contextFactory
      ?.resolveGlobalTextClient('audioInput', 'audio_input', {
        signal: AbortSignal.timeout(45_000),
        mediaRoot: tmpdir(),
      })
      .catch(() => null);
    if (audioClient) {
      const response = await audioClient.client.generateText({
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Transcribe the spoken audio verbatim in its original language. Output only the transcript text without commentary.',
              },
              { type: 'audio', path: audioPath },
            ],
          },
        ],
      });
      return response.text.trim();
    }

    throw primaryError instanceof Error ? primaryError : new Error('Audio transcription failed and no fallback model is available.');
  }

  private async findInstalledWhisperFallback(): Promise<WhisperModel | null> {
    const store = this.transcription?.models;
    if (!store || typeof store.availablePath !== 'function') return null;
    for (const candidate of ['small', 'medium', 'large-v3', 'tiny'] as const) {
      const found = await store.availablePath(candidate).catch(() => null);
      if (found) return candidate;
    }
    return null;
  }

  async handleTextInput(input: HandoffTextInputPayload): Promise<HandoffTurnOutcome> {
    const state = this.activeSession ?? (await this.ensureActiveSession(input.activeApp));
    this.absorbTurnInputContext(state, input);

    if (!state.topology.ready) {
      const message = state.topology.warnings[0] || 'No cognitive model configured for Handoff.';
      this.emit({ type: 'error', sessionId: state.sessionId, message });
      return {
        sessionId: state.sessionId,
        replyText: message,
        executedActions: 0,
        topology: state.topology,
        status: 'error',
        aborted: false,
      };
    }

    const controller = this.bus.beginTurn(state.sessionId);
    const signal = controller.signal;
    const pending = state.pendingInterruptedUtterance;
    state.pendingInterruptedUtterance = null;
    const mergedText =
      pending && Date.now() - pending.timestampMs <= BARGE_IN_COALESCE_WINDOW_MS ? `${pending.text.trim()} ${input.text.trim()}`.trim() : input.text;
    const effectiveInput: HandoffTextInputPayload = mergedText === input.text ? input : { ...input, text: mergedText };
    state.currentTurnPrompt = effectiveInput.text;
    state.currentTurnExecuted = 0;
    state.turnCount += 1;
    state.transcriptLines.push(`User: ${effectiveInput.text}`);
    this.bus.publish(state.sessionId, 'user_text', {
      text: effectiveInput.text,
      turn: state.turnCount,
    });
    if (effectiveInput.inkMarks?.length)
      this.bus.publish(state.sessionId, 'user_ink_mark', {
        count: effectiveInput.inkMarks.length,
      });

    return this.executeTurnLifecycle(state, effectiveInput, signal);
  }

  private absorbTurnInputContext(state: LiveSessionState, input: HandoffTextInputPayload): void {
    if (input.activeApp !== undefined) state.activeApp = input.activeApp;
    if (input.frameJpegBase64) {
      state.latestFrameJpegBase64 = input.frameJpegBase64;
      state.latestFrameWidth = input.frameWidth;
      state.latestFrameHeight = input.frameHeight;
    }
  }

  private async cleanSpokenTranscript(rawText: string, language: string | null): Promise<string> {
    if (!rawText) return rawText;
    // Handoff hot path: apply deterministic vocabulary/replacements + filler cleanup locally (< 1ms)
    // instead of spending 1.5–4.5s calling a remote transcript-cleanup LLM before planning.
    const ambientConfig = await this.configService.getAmbientConfig().catch(() => DEFAULT_AMBIENT_CAPTURE_CONFIG);
    const cleaned = applyVocabularyAndReplacements(rawText.trim(), {
      vocabulary: ambientConfig.vocabulary,
      replacements: ambientConfig.replacements,
      removeFillerWords: ambientConfig.removeFillerWords,
      language,
    });
    return cleaned || rawText;
  }

  private async executeTurnLifecycle(state: LiveSessionState, input: HandoffTextInputPayload, signal: AbortSignal): Promise<HandoffTurnOutcome> {
    let progress: LoopProgress = {
      replyText: '',
      totalExecuted: 0,
      aborted: false,
    };
    try {
      const playbookHints = await this.playbooks.findHintsForTurn(input.text, state.activeApp?.bundleId ?? null, state.clients.embeddings ?? null, signal);
      progress = await this.runTurnSteps(state, input, playbookHints, signal);

      if (!progress.aborted && progress.replyText) {
        await this.deliverAssistantReply(state, progress.replyText, signal);
      }
      if (!progress.aborted && this.activeSession === state) {
        state.currentTurnPrompt = null;
        state.status = 'ready';
        this.emitSessionState(state);
      }
      await this.persistSessionProgress(state);
    } catch (error) {
      progress = this.handleTurnError(state, error, progress, signal);
    }

    return {
      sessionId: state.sessionId,
      replyText: progress.replyText,
      executedActions: progress.totalExecuted,
      topology: state.topology,
      status: state.status,
      aborted: progress.aborted,
    };
  }

  private async runTurnSteps(
    state: LiveSessionState,
    input: HandoffTextInputPayload,
    playbookHints: readonly HandoffPlaybookHint[],
    signal: AbortSignal,
  ): Promise<LoopProgress> {
    const progress: LoopProgress = {
      replyText: '',
      totalExecuted: 0,
      aborted: false,
    };
    const maxSteps = Math.max(1, state.config.maxStepsPerTurn);

    for (let step = 0; step < maxSteps; step += 1) {
      const decision = await this.runSingleTurnStep(state, input, playbookHints, step, progress, signal);
      if (decision === 'abort') return { ...progress, aborted: true };
      if (decision === 'stop') break;
    }
    return progress;
  }

  private async runSingleTurnStep(
    state: LiveSessionState,
    input: HandoffTextInputPayload,
    playbookHints: readonly HandoffPlaybookHint[],
    step: number,
    progress: LoopProgress,
    signal: AbortSignal,
  ): Promise<'continue' | 'stop' | 'abort'> {
    if (signal.aborted) return 'abort';

    state.status = 'thinking';
    this.emitSessionState(state);
    const planStartedAt = Date.now();
    const plan = await this.planTurnWithDegradation(state, input, playbookHints, step, signal);
    const planMs = Date.now() - planStartedAt;
    if (signal.aborted) return 'abort';

    if (plan.replyText) progress.replyText = plan.replyText;
    this.bus.publish(state.sessionId, 'plan_generated', {
      step,
      actionCount: plan.actions.length,
      usedPieces: plan.usedPieces,
      done: plan.done,
      planMs,
    });
    if (plan.actions.length === 0) return 'stop';

    const execStartedAt = Date.now();
    const batchOutcome = await this.executePlannedBatch(state, input.text, plan, signal);
    const execMs = Date.now() - execStartedAt;
    progress.totalExecuted += batchOutcome.executedCount;
    state.currentTurnExecuted += batchOutcome.executedCount;
    state.actionCount += batchOutcome.executedCount;
    this.recordStepHistory(state, step === 0 ? input.text : undefined, batchOutcome);
    if (batchOutcome.askUserMessage) progress.replyText = batchOutcome.askUserMessage;
    this.bus.publish(state.sessionId, 'overlay_telemetry', { kind: 'step_timing', step, planMs, execMs });

    return this.evaluateStepContinuation(plan, batchOutcome, progress);
  }

  private executePlannedBatch(state: LiveSessionState, userPrompt: string, plan: HandoffTurnPlan, signal: AbortSignal): Promise<MicroBatchExecutionResult> {
    state.status = 'acting';
    this.emitSessionState(state);

    return this.executor.executeBatch({
      sessionId: state.sessionId,
      actions: plan.actions,
      desktop: this.desktop,
      activeApp: state.activeApp,
      policy: state.config.confirmationPolicy,
      protectedBundleIds: state.config.protectedBundleIds,
      userPrompt,
      screenText: plan.screenContextSummary,
      decisionsClient: state.clients.decisions ?? null,
      maxBatchActions: state.config.maxBatchActions,
      signal,
      getLatestSceneDiff: () => state.latestSceneDiff,
      onOverlayTelemetry: (telemetry) => {
        this.bus.publish(state.sessionId, 'overlay_telemetry', {
          kind: telemetry.kind,
          label: telemetry.label,
        });
        this.emit({
          type: 'overlay.telemetry',
          sessionId: state.sessionId,
          telemetry,
        });
      },
      onConfirmationPending: (confirmation) => {
        state.status = 'confirming';
        this.bus.publish(state.sessionId, 'confirmation_requested', {
          confirmationId: confirmation.confirmationId,
          kind: confirmation.action.kind,
          reason: confirmation.assessment.reason,
        });
        this.emitSessionState(state);
        this.emit({ type: 'confirm.request', confirmation });
      },
      onStepCompleted: (executedStep) => {
        this.bus.publish(state.sessionId, 'action_executed', {
          kind: executedStep.action.kind,
          executed: executedStep.executed,
          risk: executedStep.assessment.level,
        });
      },
    });
  }

  private recordStepHistory(state: LiveSessionState, userPrompt: string | undefined, batchOutcome: MicroBatchExecutionResult): void {
    const { actionSummary, resultSummary } = summarizeBatchSteps(batchOutcome);
    state.history.push({
      step: state.history.length + 1,
      userPrompt,
      actionSummary,
      resultSummary,
      sceneDiff: state.latestSceneDiff,
      frameJpegBase64: state.latestFrameJpegBase64,
      timestampMs: Date.now(),
    });
  }

  private evaluateStepContinuation(plan: HandoffTurnPlan, batch: MicroBatchExecutionResult, progress: LoopProgress): 'continue' | 'stop' | 'abort' {
    if (batch.aborted) return this.evaluateAbortedBatch(batch, progress);
    return plan.done || batch.done || plan.needsUserInput ? 'stop' : 'continue';
  }

  private evaluateAbortedBatch(batch: MicroBatchExecutionResult, progress: LoopProgress): 'continue' | 'stop' | 'abort' {
    if (batch.abortReason === 'human_interrupt') return 'abort';
    if (batch.abortReason === 'unexpected_scene_diff') return 'continue';
    if (batch.abortReason === 'blocked_by_safety' || batch.abortReason === 'confirmation_rejected') {
      progress.replyText = batch.steps.at(-1)?.skippedReason || 'Action halted by safety policy.';
    }
    return 'stop';
  }

  private async deliverAssistantReply(state: LiveSessionState, replyText: string, signal: AbortSignal): Promise<void> {
    state.transcriptLines.push(`Handoff: ${replyText}`);
    if (state.outputMode !== 'silent') {
      this.emit({
        type: 'assistant.reply',
        sessionId: state.sessionId,
        text: replyText,
        usedPieces: state.topology.activePieces,
        done: true,
      });
    }
    if (state.outputMode !== 'voice') return;

    const ttsResult = await this.tts.synthesize(replyText, {
      audioClient: state.clients.audio ?? null,
      language: await this.configService.getTranscriptionLanguage(),
      signal,
    });
    if (ttsResult.aborted || (!ttsResult.audioBase64 && !ttsResult.speakLocallyText)) return;

    this.bus.publish(state.sessionId, 'tts_ready', {
      hasAudio: Boolean(ttsResult.audioBase64),
      localFallback: Boolean(ttsResult.speakLocallyText),
    });
    this.emit({
      type: 'tts.audio',
      sessionId: state.sessionId,
      audioBase64: ttsResult.audioBase64,
      mimeType: ttsResult.mimeType,
      speakLocallyText: ttsResult.speakLocallyText,
    });
  }

  private handleTurnError(state: LiveSessionState, error: unknown, progress: LoopProgress, signal: AbortSignal): LoopProgress {
    if (signal.aborted || isAbortError(error)) return { ...progress, aborted: true };
    const message = error instanceof Error ? error.message : String(error);
    state.currentTurnPrompt = null;
    state.status = state.topology.ready ? 'ready' : 'error';
    this.bus.publish(state.sessionId, 'error', { message });
    this.emit({ type: 'error', sessionId: state.sessionId, message });
    this.emitSessionState(state, message);
    void this.persistSessionProgress(state);
    return progress;
  }

  private async planTurnWithDegradation(
    state: LiveSessionState,
    input: HandoffTextInputPayload,
    playbooks: readonly HandoffPlaybookHint[],
    step: number,
    signal: AbortSignal,
  ): Promise<HandoffTurnPlan> {
    for (let attempt = 0; attempt <= MAX_DEGRADATION_ATTEMPTS; attempt += 1) {
      try {
        return await this.invokeActiveBrain(state, input, playbooks, step, signal);
      } catch (error) {
        if (signal.aborted || isAbortError(error)) throw error;
        const canRetry = this.tryDegradeAfterError(state, error, attempt);
        if (!canRetry) throw error;
      }
    }
    throw new Error('Exhausted degradation retries.');
  }

  private invokeActiveBrain(
    state: LiveSessionState,
    input: HandoffTextInputPayload,
    playbooks: readonly HandoffPlaybookHint[],
    step: number,
    signal: AbortSignal,
  ): Promise<HandoffTurnPlan> {
    const turnInput = {
      sessionId: state.sessionId,
      turnIndex: state.turnCount,
      turnStep: step,
      userPrompt: input.text,
      outputMode: state.outputMode,
      topology: state.topology,
      capabilityVector: state.capabilityVector,
      clients: state.clients,
      desktop: this.desktop,
      activeApp: state.activeApp,
      prefetchedObservation: input.prefetchedObservation ?? null,
      frameJpegBase64: state.latestFrameJpegBase64,
      frameWidth: state.latestFrameWidth,
      frameHeight: state.latestFrameHeight,
      ocrBlocks: input.ocrBlocks,
      inkMarks: input.inkMarks,
      playbooks,
      history: state.history,
      maxBatchActions: state.config.maxBatchActions,
      signal,
    };
    return state.topology.primaryRole === 'live' && state.clients.live ? this.liveBrain.planTurn(turnInput) : this.canonicalBrain.planTurn(turnInput);
  }

  private tryDegradeAfterError(state: LiveSessionState, error: unknown, attempt: number): boolean {
    const failedPiece = this.extractFailedPiece(error);
    if (!failedPiece || attempt === MAX_DEGRADATION_ATTEMPTS) return false;
    const reason = error instanceof Error ? error.message : String(error);

    if (failedPiece === 'llm' || failedPiece === 'image') {
      const nextFallback = state.fallbackClients[failedPiece].shift();
      if (nextFallback) {
        state.clients = { ...state.clients, [failedPiece]: nextFallback.client };
        this.bus.publish(state.sessionId, 'topology_degraded', {
          failedPiece,
          nextTopologyId: state.topology.topologyId,
          fallbackModel: `${nextFallback.providerName}/${nextFallback.modelName}`,
          reason,
        });
        return true;
      }
    }

    const next = recomposeAfterFailure(state.capabilityVector, failedPiece);
    state.capabilityVector = next.vector;
    state.topology = next.summary;
    state.clients = this.dropClientForPiece(state.clients, failedPiece);

    this.bus.publish(state.sessionId, 'topology_degraded', {
      failedPiece,
      nextTopologyId: next.summary.topologyId,
      reason,
    });
    this.emit({
      type: 'topology.updated',
      sessionId: state.sessionId,
      topology: next.summary,
      degradedFrom: failedPiece,
      reason,
    });
    return next.summary.ready;
  }

  private extractFailedPiece(error: unknown): HandoffPieceId | null {
    if (error instanceof LiveTransportError) return 'live';
    if (error instanceof HandoffPieceRuntimeError) return error.failedPiece;
    return null;
  }

  private dropClientForPiece(clients: HandoffResolvedClients, failedPiece: HandoffPieceId): HandoffResolvedClients {
    return {
      ...clients,
      ...(failedPiece === 'live' ? { live: null } : {}),
      ...(failedPiece === 'decisions' ? { decisions: null } : {}),
      ...(failedPiece === 'llm' ? { llm: null } : {}),
      ...(failedPiece === 'image' ? { image: null } : {}),
      ...(failedPiece === 'voiceTts' ? { audio: null } : {}),
    };
  }

  private async ensureActiveSession(activeApp?: HandoffActiveApp | null): Promise<LiveSessionState> {
    await this.start({ activeApp });
    if (!this.activeSession) throw new Error('Failed to initialize Handoff session.');
    return this.activeSession;
  }

  private attachPreflightToTopology(
    base: HandoffTopologySummary,
    preflight: readonly HandoffPiecePreflightStatus[],
    preflightWarnings: readonly string[],
  ): HandoffTopologySummary {
    const mergedWarnings = [...new Set([...preflightWarnings, ...base.warnings])];
    return {
      ...base,
      warnings: mergedWarnings,
      ...(preflight.length > 0 ? { preflight: [...preflight] } : {}),
    };
  }

  private async resolveCapabilities(
    config: HandoffConfig,
    options?: { usePreflightCache?: boolean; signal?: AbortSignal },
  ): Promise<{
    vector: HandoffCapabilityVector;
    clients: HandoffResolvedClients;
    fallbackClients: { llm: ResolvedGlobalTextClient[]; image: ResolvedGlobalTextClient[] };
    preflight: HandoffPiecePreflightStatus[];
    preflightWarnings: string[];
  }> {
    const resolver = this.customResolver ?? (this.contextFactory as unknown as HandoffModelResolverPort | undefined);
    if (!resolver) return EMPTY_CAPABILITY_BUNDLE;

    const signal = options?.signal;
    const slots = config.slots;
    const [decisionsDesc, decisionsMock, live, llmPrimary, imagePrimary, audio, embeddings, voiceStt] = await Promise.all([
      isSlotDisabled(slots.decisions) || !resolver.resolveGlobalDecisionsDescriptor
        ? Promise.resolve(null)
        : resolver.resolveGlobalDecisionsDescriptor(normalizeSlotOverride(slots.decisions), signal).catch(() => null),
      isSlotDisabled(slots.decisions) || resolver.resolveGlobalDecisionsDescriptor || !resolver.resolveGlobalDecisionsClient
        ? Promise.resolve(null)
        : resolver.resolveGlobalDecisionsClient(normalizeSlotOverride(slots.decisions), signal).catch(() => null),
      this.resolveOptionalLive(resolver, slots.live, signal),
      this.resolveOptionalTextEntry(resolver, slots.llm, 'transcriptCleanup', 'text_generation', signal),
      this.resolveOptionalTextEntry(resolver, slots.image, 'imageInput', 'image_input', signal),
      this.resolveOptionalAudio(resolver, slots.voiceTts, signal),
      resolver.resolveGlobalEmbeddingsClient?.(signal).catch(() => null) ?? Promise.resolve(null),
      this.resolveVoiceSttEnabled(slots.voiceStt),
    ]);

    const [llmFallbacks, imageFallbacks] = await Promise.all([
      isSlotDisabled(slots.llm)
        ? Promise.resolve([])
        : (resolver
            .resolveGlobalFallbackTextClients?.('text_generation', {
              excludeModelIds: llmPrimary ? [llmPrimary.modelId] : [],
              signal,
              limit: 4,
            })
            .catch(() => []) ?? Promise.resolve([])),
      isSlotDisabled(slots.image)
        ? Promise.resolve([])
        : (resolver
            .resolveGlobalFallbackTextClients?.('image_input', {
              excludeModelIds: imagePrimary ? [imagePrimary.modelId] : [],
              signal,
              limit: 3,
            })
            .catch(() => []) ?? Promise.resolve([])),
    ]);

    const validator = this.preflightService ?? new HandoffModelPreflightService();
    const validated = await validator.validateAndSelect(
      {
        decisions: decisionsDesc,
        decisionsFallbackClient: decisionsMock,
        live,
        llmPrimary,
        llmFallbacks,
        imagePrimary,
        imageFallbacks,
        voiceStt,
        voiceTtsClient: audio,
        embeddingsClient: embeddings,
      },
      { useCache: options?.usePreflightCache === true, signal },
    );

    return {
      vector: validated.vector,
      clients: validated.clients,
      fallbackClients: validated.fallbackClients,
      preflight: validated.preflight,
      preflightWarnings: validated.warnings,
    };
  }

  private resolveOptionalLive(resolver: HandoffModelResolverPort, slotValue: string, signal?: AbortSignal) {
    if (isSlotDisabled(slotValue) || !resolver.resolveGlobalLiveClient) return Promise.resolve(null);
    return resolver
      .resolveGlobalLiveClient({
        modelRef: normalizeSlotOverride(slotValue),
        signal,
      })
      .catch(() => null);
  }

  private resolveOptionalAudio(resolver: HandoffModelResolverPort, slotValue: string, signal?: AbortSignal) {
    if (isSlotDisabled(slotValue) || !resolver.resolveGlobalAudioClient) return Promise.resolve(null);
    return resolver
      .resolveGlobalAudioClient({
        modelRef: normalizeSlotOverride(slotValue),
        signal,
      })
      .catch(() => null);
  }

  private resolveOptionalTextEntry(
    resolver: HandoffModelResolverPort,
    slotValue: string,
    fallbackSlot: 'transcriptCleanup' | 'imageInput',
    capability: 'text_generation' | 'image_input',
    signal?: AbortSignal,
  ): Promise<ResolvedGlobalTextClient | null> {
    if (isSlotDisabled(slotValue)) return Promise.resolve(null);
    const ref = normalizeSlotOverride(slotValue);
    const promise = resolver.resolveGlobalTextClientByRef
      ? resolver.resolveGlobalTextClientByRef(ref, fallbackSlot, capability, {
          signal,
        })
      : resolver.resolveGlobalTextClient(fallbackSlot, capability, { signal });
    return promise.catch(() => null);
  }

  private async resolveVoiceSttEnabled(slotValue: string): Promise<boolean> {
    if (isSlotDisabled(slotValue)) return false;
    const settings = await this.configService.getUserSettings();
    return Boolean(settings?.defaultCapabilityModels?.transcription?.modelId || settings?.transcriptionModelId || this.transcription);
  }

  private async persistSessionProgress(state: LiveSessionState): Promise<void> {
    await this.repository
      .updateSession(state.sessionId, {
        topologyId: state.topology.topologyId,
        activePiecesJson: JSON.stringify(state.topology.activePieces),
        outputMode: state.outputMode,
        status: state.status,
        turnCount: state.turnCount,
        actionCount: state.actionCount,
        transcriptSummary: state.transcriptLines.slice(-30).join('\n').slice(0, 4000),
        timelineJson: JSON.stringify(this.bus.getTimeline(state.sessionId)),
      })
      .catch(() => null);
  }

  private toSnapshot(state: LiveSessionState): ActiveHandoffSessionSnapshot {
    return {
      sessionId: state.sessionId,
      status: state.status,
      outputMode: state.outputMode,
      topology: state.topology,
      managedMcpPid: this.desktop.getManagedServerPid(),
      turnCount: state.turnCount,
      actionCount: state.actionCount,
      activeApp: state.activeApp,
    };
  }

  private emitSessionState(state: LiveSessionState, reason?: string): void {
    this.emit({
      type: 'session.state',
      sessionId: state.sessionId,
      status: state.status,
      outputMode: state.outputMode,
      topology: state.topology,
      managedMcpPid: this.desktop.getManagedServerPid(),
      turnCount: state.turnCount,
      actionCount: state.actionCount,
      activeApp: state.activeApp,
      ...(reason ? { reason } : {}),
    });

    this.ambientEvents?.emit({
      type: 'handoff.state',
      sessionId: state.sessionId,
      status: state.status,
      topologyId: state.topology.topologyId,
    });
  }

  private emit(event: HandoffServerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Never allow listener errors to disrupt session state.
      }
    }
  }
}
