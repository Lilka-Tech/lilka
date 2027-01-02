import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import type { AmbientCaptureConfig } from '@/shared/models/ambient-capture.schema';
import {
  DEFAULT_HANDOFF_CONFIG,
  type HandoffAction,
  type HandoffClientWsMessage,
  type HandoffOutputMode,
  type HandoffOverlayTelemetry,
  type HandoffPieceId,
  type HandoffSafetyAssessment,
  type HandoffSessionStatus,
  type HandoffTopologySummary,
} from '@/shared/models/handoff.schema';
import type { FloatingBarMode, FloatingBarPayload } from './floating-bar';
import { spawnMacLocalSpeech } from './local-speech';

const WS_OPEN_READY_STATE = 1;
const WS_CONNECT_TIMEOUT_MS = 5_000;
const HUMAN_POLL_INTERVAL_MS = 30;
const VAD_POLL_INTERVAL_MS = 50;
const SCENE_POLL_INTERVAL_MS = 180;
const SCENE_DIFF_THRESHOLD = 0.04;
const SCENE_SETTLED_MS = 120;
const LIVE_FRAME_MAX_WIDTH = 1280;
const LIVE_FRAME_QUALITY = 75;
const TTS_FALLBACK_UNDUCK_MS = 30_000;
const WS_RECONNECT_BASE_MS = 900;
const WS_RECONNECT_MAX_MS = 5_000;
const WS_RECONNECT_MAX_ATTEMPTS = 12;

export interface HandoffActiveAppContext {
  bundleId: string;
  appName: string;
  pid: number;
}

export interface HandoffNativeAddon {
  setHotkeyHandoffActive(active: boolean): void;
  startHumanInterruptWatch(ignoredPids?: number[] | null): void;
  updateHumanInterruptIgnoredPids(ignoredPids: number[]): void;
  setHumanInterruptActuationWindow(active: boolean): void;
  drainHumanInterruptsJson(): string;
  stopHumanInterruptWatch(): void;
  startLiveScreenWatch(displayId?: number | null, excludePid?: number | null): void;
  stopLiveScreenWatch(): void;
  markLiveSceneBaseline(): void;
  pollLiveSceneStateJson(): string;
  grabLiveFrameJpegJson(maxWidth?: number | null, quality?: number | null, cropNorm?: [number, number, number, number] | null): string;
  ocrLiveFrameJson(cropNorm?: [number, number, number, number] | null): string;
  readActiveAppContextJson(): string;
  startMicCapture(outputPath: string, deviceName?: string | null): void;
  stopMicCaptureJson(): string;
  currentMicRms(): number;
  startMicVadStream(outputDir: string, deviceName?: string | null, silenceMs?: number | null, thresholdRms?: number | null): void;
  drainMicVadEventsJson(): string;
  setMicVadDucked(ducked: boolean): void;
  stopMicVadStream(): void;
}

export interface HandoffFloatingBarPort {
  showState(payload: FloatingBarPayload): void;
  sendMeter(data: { micRms: number; sourceRms?: number; elapsedMs?: number }): void;
  sendCommand(command: string, payload?: Record<string, unknown>): void;
  setFocusableTemporarily(focusable: boolean): void;
}

export interface HandoffDrawingOverlayPort {
  showOnActiveDisplay(): {
    displayId: number;
    bounds: { x: number; y: number; width: number; height: number };
  };
  setInteractive(interactive: boolean): void;
  clearCanvas(): void;
  sendHandoffTelemetry(telemetry: HandoffOverlayTelemetry): void;
  hide(): void;
}

export interface HandoffWebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  on(event: 'open', listener: () => void): unknown;
  on(event: 'message', listener: (data: unknown) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
}

export interface HandoffLocalSpeechProcess {
  kill(): unknown;
  once(event: 'exit' | 'error', listener: () => void): unknown;
}

export interface HandoffPendingConfirmation {
  confirmationId: string;
  sessionId: string;
  action: HandoffAction;
  assessment: HandoffSafetyAssessment;
  createdAtMs: number;
}

export interface HandoffInkStrokeInput {
  tool?: string;
  points: [number, number][];
}

interface HandoffInkMark {
  shape: string;
  boxNorm: [number, number, number, number];
  label?: string | null;
}

interface NativeSceneState {
  active?: boolean;
  frameSeq?: number;
  timestampMs?: number;
  sceneDiff?: number;
  settledMs?: number;
}

interface NativeLiveFrame {
  base64: string;
  width: number;
  height: number;
}

interface NativeHumanInterrupt {
  action?: string;
  kind?: string;
  reason?: string;
  timestampMs?: number;
}

interface NativeMicVadEvent {
  kind: 'speech_start' | 'speech_chunk' | 'speech_end';
  timestampMs?: number;
  pcm16Base64?: string | null;
  sampleRate?: number | null;
  audioPath?: string | null;
  durationMs?: number | null;
  rms?: number | null;
}

interface BootstrapResponse {
  ok?: boolean;
  wsPath?: string;
  token?: string;
  activeSession?: ServerSessionSnapshot | null;
}

interface ServerSessionSnapshot {
  sessionId: string;
  status: HandoffSessionStatus;
  outputMode: HandoffOutputMode;
  topology: HandoffTopologySummary;
  managedMcpPid: number | null;
  turnCount: number;
  actionCount: number;
  activeApp?: HandoffActiveAppContext | null;
}

type ServerWsEvent =
  | { type: 'connected'; activeSession?: ServerSessionSnapshot | null }
  | {
      type: 'session.state';
      sessionId: string | null;
      status: HandoffSessionStatus;
      outputMode: HandoffOutputMode;
      topology: HandoffTopologySummary;
      managedMcpPid: number | null;
      turnCount: number;
      actionCount: number;
      activeApp?: HandoffActiveAppContext | null;
      reason?: string;
    }
  | {
      type: 'topology.updated';
      sessionId: string;
      topology: HandoffTopologySummary;
      degradedFrom?: HandoffPieceId;
      reason?: string;
    }
  | {
      type: 'overlay.telemetry';
      sessionId: string;
      telemetry: HandoffOverlayTelemetry;
    }
  | { type: 'confirm.request'; confirmation: HandoffPendingConfirmation }
  | {
      type: 'assistant.reply';
      sessionId: string;
      text: string;
      usedPieces: HandoffPieceId[];
      done: boolean;
    }
  | {
      type: 'tts.audio';
      sessionId: string;
      audioBase64: string | null;
      mimeType: string | null;
      speakLocallyText: string | null;
    }
  | {
      type: 'transcript.ready';
      sessionId: string;
      text: string;
      rawText: string;
    }
  | { type: 'error'; sessionId: string | null; message: string };

export interface HandoffDesktopControllerDeps {
  baseUrl: string;
  getAddon: () => HandoffNativeAddon | null;
  getConfig: () => AmbientCaptureConfig | null;
  refreshConfig?: () => Promise<void>;
  getActiveDisplayId?: () => number;
  floatingBar: HandoffFloatingBarPort;
  drawingOverlay: HandoffDrawingOverlayPort;
  setStatus: (mode: FloatingBarMode, detail?: Record<string, unknown>) => void;
  ensureMicPermission?: () => Promise<boolean>;
  restorePreviousAppFocus?: (appContext: HandoffActiveAppContext | null) => void;
  fetchImpl?: typeof fetch;
  createWebSocket?: (url: string, options: { headers: Record<string, string> }) => HandoffWebSocketLike;
  spawnLocalSpeech?: (text: string) => HandoffLocalSpeechProcess | null;
  processPid?: number;
  humanPollIntervalMs?: number;
  vadPollIntervalMs?: number;
  scenePollIntervalMs?: number;
}

const STATUS_TO_FLOATING_MODE = new Map<HandoffSessionStatus, FloatingBarMode>([
  ['ready', 'handoff_ready'],
  ['listening', 'handoff_listening'],
  ['thinking', 'handoff_thinking'],
  ['acting', 'handoff_acting'],
  ['confirming', 'handoff_confirm'],
  ['paused', 'handoff_paused'],
  ['error', 'handoff_paused'],
]);

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function buildWebSocketUrl(baseUrl: string, wsPath: string, token: string): string {
  const parsed = new URL(baseUrl);
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`Handoff WebSocket only permits loopback hosts, received "${parsed.hostname}".`);
  }
  parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  parsed.pathname = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  parsed.searchParams.set('token', token);
  return parsed.toString();
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function decodeWsMessage(raw: unknown): ServerWsEvent | null {
  const text = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw ?? '');
  const parsed = parseJsonSafe<Record<string, unknown> | null>(text, null);
  return parsed && typeof parsed.type === 'string' ? (parsed as unknown as ServerWsEvent) : null;
}

function allocateHandoffStagingDir(subfolder: string): string {
  const dir = path.join(tmpdir(), subfolder);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function computeStrokeBoxNorm(points: readonly [number, number][]): [number, number, number, number] | null {
  if (points.length === 0) return null;
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const [px, py] of points) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  const x = Math.max(0, Math.min(1, minX));
  const y = Math.max(0, Math.min(1, minY));
  const w = Math.max(0.01, Math.min(1 - x, maxX - minX));
  const h = Math.max(0.01, Math.min(1 - y, maxY - minY));
  return [x, y, w, h];
}

function defaultCreateWebSocket(url: string, options: { headers: Record<string, string> }): HandoffWebSocketLike {
  return new WebSocket(url, options) as unknown as HandoffWebSocketLike;
}

function defaultSpawnLocalSpeech(text: string): HandoffLocalSpeechProcess | null {
  return spawnMacLocalSpeech(text);
}

function safeCall(fn: () => void): void {
  try {
    fn();
  } catch {
    // Ignore best-effort native teardown errors.
  }
}

export class HandoffDesktopController {
  private active = false;
  private starting = false;
  private userStopped = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionId: string | null = null;
  private sessionStatus: HandoffSessionStatus = 'idle';
  private outputMode: HandoffOutputMode = DEFAULT_HANDOFF_CONFIG.outputMode;
  private topology: HandoffTopologySummary | null = null;
  private managedMcpPid: number | null = null;
  private activeApp: HandoffActiveAppContext | null = null;
  private turnCount = 0;
  private actionCount = 0;
  private lastReplyText = '';
  private lastTranscript = '';
  private lastError: string | null = null;
  private degradedNotice: string | null = null;
  private pendingConfirmation: HandoffPendingConfirmation | null = null;
  private inkMode = false;
  private pendingInkMarks: HandoffInkMark[] = [];
  private pttActive = false;
  private pttAudioPath: string | null = null;
  private vadRunning = false;
  private overlayVisible = false;
  private startedAtMs = 0;
  private lastSentSceneSeq = 0;

  private ws: HandoffWebSocketLike | null = null;
  private humanPollTimer: ReturnType<typeof setInterval> | null = null;
  private vadPollTimer: ReturnType<typeof setInterval> | null = null;
  private scenePollTimer: ReturnType<typeof setInterval> | null = null;
  private activeSpeechProc: HandoffLocalSpeechProcess | null = null;
  private ttsPlaying = false;
  private ttsFallbackTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly processPid: number;
  private readonly fetchImpl: typeof fetch;
  private readonly createWebSocket: (url: string, options: { headers: Record<string, string> }) => HandoffWebSocketLike;
  private readonly spawnLocalSpeech: (text: string) => HandoffLocalSpeechProcess | null;

  constructor(private readonly deps: HandoffDesktopControllerDeps) {
    this.processPid = deps.processPid ?? process.pid;
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.createWebSocket = deps.createWebSocket ?? defaultCreateWebSocket;
    this.spawnLocalSpeech = deps.spawnLocalSpeech ?? defaultSpawnLocalSpeech;
  }

  isActive(): boolean {
    return this.active;
  }

  isInkMode(): boolean {
    return this.active && this.inkMode;
  }

  getStartedAtMs(): number {
    return this.startedAtMs;
  }

  getCurrentMicRms(): number {
    const addon = this.deps.getAddon();
    if (!addon || (!this.pttActive && !this.vadRunning)) return 0;
    try {
      return addon.currentMicRms();
    } catch {
      return 0;
    }
  }

  async toggleSession(): Promise<{ ok: boolean; active: boolean }> {
    if (this.active) {
      await this.stopSession();
      return { ok: true, active: false };
    }
    const started = await this.startSession();
    return { ok: started, active: this.active };
  }

  async startSession(): Promise<boolean> {
    this.clearReconnectTimer();
    this.userStopped = false;
    this.reconnectAttempts = 0;
    if (this.active && (!this.ws || this.ws.readyState !== WS_OPEN_READY_STATE)) {
      this.cleanupLocalSession(false);
    }
    if (this.active || this.starting) return this.active;
    this.starting = true;
    await this.deps.refreshConfig?.().catch(() => undefined);
    const config = this.getHandoffConfig();
    this.activeApp = this.readActiveApp();

    try {
      const bootstrap = await this.fetchBootstrap();
      const wsUrl = buildWebSocketUrl(this.deps.baseUrl, bootstrap.wsPath, bootstrap.token);
      const ws = await this.openWebSocket(wsUrl, bootstrap.token);
      this.ws = ws;
      this.bindSocketListeners(ws);
      this.initializeActiveSessionState(config);
      this.startNativeWatches(config);
      this.sendWs({
        type: 'session.start',
        outputMode: config.outputMode,
        activeApp: this.activeApp,
      });
      this.emitFloatingBarState();
      await this.maybeStartVadStream(config);
      return true;
    } catch (error) {
      this.starting = false;
      this.cleanupLocalSession(false);
      this.deps.setStatus('error_toast', {
        message: error instanceof Error ? error.message : 'Falha ao iniciar Handoff.',
      });
      return false;
    }
  }

  async stopSession(): Promise<void> {
    this.userStopped = true;
    this.clearReconnectTimer();
    this.cancelTtsPlayback();
    this.sendWs({ type: 'session.stop' });
    this.cleanupLocalSession(true);
  }

  dispose(): void {
    this.userStopped = true;
    this.clearReconnectTimer();
    this.cancelTtsPlayback();
    this.cleanupLocalSession(false);
  }

  async startPtt(): Promise<{ ok: boolean }> {
    if (!this.active) {
      const started = await this.startSession();
      if (!started) return { ok: false };
    }
    this.cancelTtsPlayback();
    this.maybeNotifyBargeIn();
    if (this.vadRunning) {
      this.sessionStatus = 'listening';
      this.emitFloatingBarState();
      return { ok: true };
    }
    if (this.pttActive) return { ok: true };
    return this.beginPttMicCapture();
  }

  async stopPtt(): Promise<{ ok: boolean }> {
    if (!this.pttActive || !this.pttAudioPath) return { ok: false };
    const audioPath = this.pttAudioPath;
    this.pttActive = false;
    this.pttAudioPath = null;
    const summary = this.stopMicCaptureSafely();
    if (!summary || summary.digitalSilence || summary.sampleCount < 1600) {
      await unlink(audioPath).catch(() => undefined);
      this.sessionStatus = 'ready';
      this.emitFloatingBarState();
      return { ok: false };
    }
    this.submitAudioFileTurn(audioPath, summary.durationMs);
    return { ok: true };
  }

  async togglePtt(): Promise<{ ok: boolean }> {
    if (!this.active) {
      return this.startPtt();
    }
    const config = this.getHandoffConfig();
    if (config.voiceInputMode === 'vad') {
      if (this.vadRunning) {
        const addon = this.deps.getAddon();
        if (addon) safeCall(() => addon.stopMicVadStream());
        this.vadRunning = false;
        this.emitFloatingBarState();
        return { ok: true };
      }
      await this.maybeStartVadStream(config);
      return { ok: this.vadRunning };
    }
    return this.pttActive ? this.stopPtt() : this.startPtt();
  }

  async sendTextPrompt(rawText: string): Promise<{ ok: boolean }> {
    const text = rawText.trim();
    if (!text) return { ok: false };
    if (!this.active && !(await this.startSession())) return { ok: false };

    this.cancelTtsPlayback();
    this.deps.floatingBar.setFocusableTemporarily(false);
    this.deps.restorePreviousAppFocus?.(this.activeApp);
    if (this.inkMode) this.setInkModeInternal(false);

    const frame = this.grabLatestFrame();
    const inkMarks = this.pendingInkMarks.splice(0);
    if (inkMarks.length > 0) this.deps.drawingOverlay.clearCanvas();

    this.lastTranscript = text;
    this.lastError = null;
    this.sendWs({
      type: 'input.text',
      text,
      activeApp: this.activeApp,
      ...(frame
        ? {
            frameJpegBase64: frame.base64,
            frameWidth: frame.width,
            frameHeight: frame.height,
          }
        : {}),
      ...(inkMarks.length > 0 ? { inkMarks } : {}),
    });
    this.sessionStatus = 'thinking';
    this.emitFloatingBarState();
    return { ok: true };
  }

  toggleInkMode(force?: boolean): { active: boolean } {
    if (!this.active) return { active: false };
    const next = force !== undefined ? force : !this.inkMode;
    this.setInkModeInternal(next);
    this.emitFloatingBarState();
    return { active: this.inkMode };
  }

  recordInkStroke(stroke: HandoffInkStrokeInput): void {
    if (!this.active || !this.inkMode) return;
    const boxNorm = computeStrokeBoxNorm(stroke.points);
    if (!boxNorm) return;
    this.pendingInkMarks.push({
      shape: stroke.tool || 'stroke',
      boxNorm,
      label: null,
    });
    this.emitFloatingBarState();
  }

  approveConfirmation(confirmationId: string, approved: boolean): { ok: boolean } {
    if (!this.active || !confirmationId) return { ok: false };
    this.pendingConfirmation = null;
    this.deps.floatingBar.setFocusableTemporarily(false);
    this.sendWs({ type: 'confirm.decision', confirmationId, approved });
    this.sessionStatus = approved ? 'thinking' : 'ready';
    this.emitFloatingBarState();
    return { ok: true };
  }

  setOutputMode(mode: HandoffOutputMode): { ok: boolean } {
    this.outputMode = mode;
    if (mode !== 'voice') this.cancelTtsPlayback();
    if (this.active) {
      this.sendWs({ type: 'session.set_output_mode', outputMode: mode });
      this.emitFloatingBarState();
    }
    return { ok: true };
  }

  pause(reason?: string): { ok: boolean } {
    if (!this.active) return { ok: false };
    this.cancelTtsPlayback();
    this.sendWs({ type: 'session.pause', ...(reason ? { reason } : {}) });
    this.sessionStatus = 'paused';
    this.pendingConfirmation = null;
    this.emitFloatingBarState();
    return { ok: true };
  }

  resume(): { ok: boolean } {
    if (!this.active) return { ok: false };
    this.lastError = null;
    if (!this.ws || this.ws.readyState !== WS_OPEN_READY_STATE) {
      this.reconnectAttempts = 0;
      this.clearReconnectTimer();
      void this.attemptWsReconnect();
      return { ok: true };
    }
    this.sendWs({ type: 'session.resume' });
    this.sessionStatus = 'ready';
    this.emitFloatingBarState();
    return { ok: true };
  }

  togglePause(): { ok: boolean } {
    return this.sessionStatus === 'paused' ? this.resume() : this.pause('ui_pause');
  }

  interruptTurn(): { ok: boolean } {
    if (!this.active) return { ok: false };
    if (this.inkMode) {
      this.setInkModeInternal(false);
      this.emitFloatingBarState();
      return { ok: true };
    }
    if (this.pttActive) {
      this.cancelActivePttMic();
    }
    if (this.pendingConfirmation) {
      return this.approveConfirmation(this.pendingConfirmation.confirmationId, false);
    }
    this.cancelTtsPlayback();
    this.sendWs({
      type: 'human.interrupt',
      source: 'escape',
      timestampMs: Date.now(),
    });
    this.sessionStatus = 'paused';
    this.deps.drawingOverlay.sendHandoffTelemetry({
      kind: 'clear',
      tone: 'paused',
    });
    this.emitFloatingBarState();
    return { ok: true };
  }

  notifyTtsPlaybackEnded(): void {
    this.clearTtsFallbackTimer();
    this.ttsPlaying = false;
    this.setMicVadDucked(false);
  }

  private getHandoffConfig() {
    return this.deps.getConfig()?.handoff ?? DEFAULT_HANDOFF_CONFIG;
  }

  private initializeActiveSessionState(config: ReturnType<HandoffDesktopController['getHandoffConfig']>): void {
    this.active = true;
    this.starting = false;
    this.sessionId = null;
    this.sessionStatus = 'ready';
    this.outputMode = config.outputMode;
    this.topology = null;
    this.managedMcpPid = null;
    this.turnCount = 0;
    this.actionCount = 0;
    this.lastReplyText = '';
    this.lastTranscript = '';
    this.lastError = null;
    this.degradedNotice = null;
    this.pendingConfirmation = null;
    this.inkMode = false;
    this.pendingInkMarks = [];
    this.lastSentSceneSeq = 0;
    this.startedAtMs = Date.now();
  }

  private startNativeWatches(config: ReturnType<HandoffDesktopController['getHandoffConfig']>): void {
    const displayId = this.deps.getActiveDisplayId?.() ?? null;
    const addon = this.deps.getAddon();
    if (addon) {
      safeCall(() => addon.startLiveScreenWatch(displayId, this.processPid));
      safeCall(() => addon.startHumanInterruptWatch([this.processPid]));
      safeCall(() => addon.setHotkeyHandoffActive(true));
    }
    this.startPollingLoops(config.voiceInputMode === 'vad');
  }

  private ensureOverlayShown(): void {
    if (this.overlayVisible) return;
    this.deps.drawingOverlay.showOnActiveDisplay();
    this.deps.drawingOverlay.setInteractive(this.inkMode);
    this.overlayVisible = true;
  }

  private async maybeStartVadStream(config: ReturnType<HandoffDesktopController['getHandoffConfig']>): Promise<void> {
    if (config.voiceInputMode !== 'vad') return;
    const addon = this.deps.getAddon();
    if (!addon) return;
    const micGranted = this.deps.ensureMicPermission ? await this.deps.ensureMicPermission() : true;
    if (!micGranted) {
      this.vadRunning = false;
      this.lastError = 'Permissão de Microfone negada no macOS. Ative em Ajustes › Privacidade › Microfone.';
      this.emitFloatingBarState();
      return;
    }
    if (!this.active) return;

    const outputDir = allocateHandoffStagingDir('lilka-handoff-vad');
    const preferredMic = this.deps.getConfig()?.preferredMicDevice ?? null;
    try {
      addon.startMicVadStream(outputDir, preferredMic, config.vadSilenceMs, null);
      this.vadRunning = true;
      this.lastError = null;
      this.emitFloatingBarState();
    } catch (error) {
      this.vadRunning = false;
      this.lastError = error instanceof Error ? error.message : 'Não foi possível iniciar o microfone contínuo (VAD).';
      this.emitFloatingBarState();
    }
  }

  private startPollingLoops(enableVadPoll: boolean): void {
    this.stopPollingLoops();
    const humanMs = this.deps.humanPollIntervalMs ?? HUMAN_POLL_INTERVAL_MS;
    const sceneMs = this.deps.scenePollIntervalMs ?? SCENE_POLL_INTERVAL_MS;
    const vadMs = this.deps.vadPollIntervalMs ?? VAD_POLL_INTERVAL_MS;

    this.humanPollTimer = setInterval(() => this.pollHumanInterruptsOnce(), humanMs);
    this.scenePollTimer = setInterval(() => this.pollLiveSceneOnce(), sceneMs);
    if (enableVadPoll) {
      this.vadPollTimer = setInterval(() => this.pollVadEventsOnce(), vadMs);
    }
  }

  private stopPollingLoops(): void {
    if (this.humanPollTimer) clearInterval(this.humanPollTimer);
    if (this.vadPollTimer) clearInterval(this.vadPollTimer);
    if (this.scenePollTimer) clearInterval(this.scenePollTimer);
    this.humanPollTimer = null;
    this.vadPollTimer = null;
    this.scenePollTimer = null;
  }

  private pollHumanInterruptsOnce(): void {
    if (!this.active) return;
    const addon = this.deps.getAddon();
    if (!addon) return;
    const events = parseJsonSafe<NativeHumanInterrupt[]>(addon.drainHumanInterruptsJson(), []);
    const isAgentBusy = this.sessionStatus === 'acting' || this.sessionStatus === 'thinking';
    if (events.length === 0 || !isAgentBusy || this.inkMode) return;

    this.cancelTtsPlayback();
    this.sendWs({
      type: 'human.interrupt',
      source: 'mouse',
      timestampMs: events[0]?.timestampMs ?? Date.now(),
    });
    this.sessionStatus = 'paused';
    this.pendingConfirmation = null;
    if (this.overlayVisible) {
      this.deps.drawingOverlay.sendHandoffTelemetry({
        kind: 'clear',
        tone: 'paused',
      });
    }
    this.emitFloatingBarState();
  }

  private pollVadEventsOnce(): void {
    if (!this.active || !this.vadRunning) return;
    const addon = this.deps.getAddon();
    if (!addon) return;
    const events = parseJsonSafe<NativeMicVadEvent[]>(addon.drainMicVadEventsJson(), []);
    for (const event of events) {
      this.handleVadEvent(event);
    }
  }

  private handleVadEvent(event: NativeMicVadEvent): void {
    if (event.kind === 'speech_start') {
      this.cancelTtsPlayback();
      this.maybeNotifyBargeIn(event.timestampMs);
      this.sessionStatus = 'listening';
      this.emitFloatingBarState();
      return;
    }
    if (event.kind === 'speech_chunk') {
      if (!event.pcm16Base64) return;
      this.sendWs({
        type: 'input.audio_chunk',
        pcm16Base64: event.pcm16Base64,
        sampleRate: event.sampleRate ?? 16_000,
        speechEnd: false,
      });
      return;
    }
    if (event.kind === 'speech_end' && event.audioPath) {
      this.submitAudioFileTurn(event.audioPath, event.durationMs ?? undefined);
    }
  }

  private pollLiveSceneOnce(): void {
    const addon = this.active ? this.deps.getAddon() : null;
    if (!addon) return;
    const change = this.readSettledSceneChange(addon);
    if (!change) return;

    this.lastSentSceneSeq = change.frameSeq;
    const frame = this.grabLatestFrame();
    this.sendWs({
      type: 'screen.scene_changed',
      frameSeq: change.frameSeq,
      sceneDiff: change.sceneDiff,
      settledMs: change.settledMs,
      ...(frame
        ? {
            frameJpegBase64: frame.base64,
            frameWidth: frame.width,
            frameHeight: frame.height,
          }
        : {}),
      activeApp: this.readActiveApp() ?? this.activeApp,
    });
    safeCall(() => addon.markLiveSceneBaseline());
  }

  private readSettledSceneChange(addon: HandoffNativeAddon): { frameSeq: number; sceneDiff: number; settledMs: number } | null {
    const state = parseJsonSafe<NativeSceneState>(addon.pollLiveSceneStateJson(), {});
    const frameSeq = state.frameSeq ?? 0;
    const sceneDiff = state.sceneDiff ?? 0;
    const settledMs = state.settledMs ?? 0;
    if (!state.active || frameSeq <= 0 || frameSeq === this.lastSentSceneSeq) return null;
    if (sceneDiff < SCENE_DIFF_THRESHOLD || settledMs < SCENE_SETTLED_MS) return null;
    return { frameSeq, sceneDiff, settledMs };
  }

  private async fetchBootstrap(): Promise<{ wsPath: string; token: string }> {
    const response = await this.fetchImpl(`${this.deps.baseUrl}/api/handoff/bootstrap`);
    if (!response.ok) throw new Error(`Falha no bootstrap do Handoff (HTTP ${response.status}).`);
    const body = (await response.json()) as BootstrapResponse;
    if (!body.ok || !body.wsPath || !body.token) {
      throw new Error('Resposta de bootstrap do Handoff inválida.');
    }
    return { wsPath: body.wsPath, token: body.token };
  }

  private openWebSocket(wsUrl: string, token: string): Promise<HandoffWebSocketLike> {
    return new Promise((resolve, reject) => {
      const ws = this.createWebSocket(wsUrl, {
        headers: { 'x-lilka-handoff-token': token },
      });
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        safeCall(() => ws.close());
        reject(new Error('Tempo esgotado conectando ao WebSocket do Handoff.'));
      }, WS_CONNECT_TIMEOUT_MS);

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(ws);
      };

      if (ws.readyState === WS_OPEN_READY_STATE) {
        finish();
        return;
      }
      ws.on('open', () => finish());
      ws.on('error', (err) => finish(err instanceof Error ? err : new Error('Erro de conexão WebSocket do Handoff.')));
      ws.on('close', () => finish(new Error('Conexão WebSocket do Handoff encerrada durante abertura.')));
    });
  }

  private bindSocketListeners(ws: HandoffWebSocketLike): void {
    ws.on('message', (raw) => {
      const event = decodeWsMessage(raw);
      if (event) this.handleServerEvent(event);
    });
    ws.on('close', () => {
      if (this.ws !== ws || !this.active) return;
      this.ws = null;
      if (this.userStopped) {
        this.cleanupLocalSession(true);
        return;
      }
      this.scheduleWsReconnect();
    });
    ws.on('error', () => {
      // Handled by close event when connection drops.
    });
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleWsReconnect(): void {
    if (!this.active || this.userStopped || this.reconnectTimer) return;
    if (this.reconnectAttempts >= WS_RECONNECT_MAX_ATTEMPTS) {
      this.sessionStatus = 'paused';
      this.lastError = 'Conexão com o Handoff interrompida. Clique em Retomar ou Finalizar.';
      this.emitFloatingBarState();
      return;
    }
    const delayMs = Math.min(WS_RECONNECT_MAX_MS, WS_RECONNECT_BASE_MS * 2 ** Math.min(this.reconnectAttempts, 3));
    this.reconnectAttempts += 1;
    this.sessionStatus = 'paused';
    this.degradedNotice = 'Reconectando ao Handoff…';
    this.emitFloatingBarState();

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.attemptWsReconnect();
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private async attemptWsReconnect(): Promise<void> {
    if (!this.active || this.userStopped) return;
    try {
      const bootstrap = await this.fetchBootstrap();
      if (!this.active || this.userStopped) return;
      const wsUrl = buildWebSocketUrl(this.deps.baseUrl, bootstrap.wsPath, bootstrap.token);
      const ws = await this.openWebSocket(wsUrl, bootstrap.token);
      if (!this.active || this.userStopped) {
        safeCall(() => ws.close());
        return;
      }
      this.ws = ws;
      this.reconnectAttempts = 0;
      this.degradedNotice = null;
      this.lastError = null;
      this.bindSocketListeners(ws);
      this.sendWs({
        type: 'session.start',
        outputMode: this.outputMode,
        activeApp: this.readActiveApp() ?? this.activeApp,
      });
      this.sessionStatus = 'ready';
      this.emitFloatingBarState();
    } catch {
      this.scheduleWsReconnect();
    }
  }

  private handleServerEvent(event: ServerWsEvent): void {
    const handlers: Record<ServerWsEvent['type'], () => void> = {
      connected: () => {
        if (event.type === 'connected' && event.activeSession) this.syncFromSnapshot(event.activeSession);
      },
      'session.state': () => {
        if (event.type === 'session.state') this.handleSessionStateEvent(event);
      },
      'topology.updated': () => {
        if (event.type === 'topology.updated') this.handleTopologyUpdatedEvent(event);
      },
      'overlay.telemetry': () => {
        if (event.type !== 'overlay.telemetry') return;
        if (event.telemetry.kind !== 'clear') this.ensureOverlayShown();
        if (this.overlayVisible) this.deps.drawingOverlay.sendHandoffTelemetry(event.telemetry);
      },
      'confirm.request': () => {
        if (event.type === 'confirm.request') this.handleConfirmRequestEvent(event);
      },
      'assistant.reply': () => {
        if (event.type === 'assistant.reply') {
          this.lastReplyText = event.text;
          this.lastError = null;
          this.emitFloatingBarState();
        }
      },
      'transcript.ready': () => {
        if (event.type === 'transcript.ready') {
          this.lastTranscript = event.text;
          this.emitFloatingBarState();
        }
      },
      'tts.audio': () => {
        if (event.type === 'tts.audio') this.playTtsAudio(event);
      },
      error: () => {
        if (event.type === 'error') {
          this.lastError = event.message;
          this.emitFloatingBarState();
        }
      },
    };
    handlers[event.type]?.();
  }

  private handleTopologyUpdatedEvent(event: Extract<ServerWsEvent, { type: 'topology.updated' }>): void {
    this.topology = event.topology;
    this.degradedNotice = event.degradedFrom ? `${event.degradedFrom} indisponível · usando ${event.topology.label}` : (event.reason ?? null);
    this.emitFloatingBarState();
  }

  private handleConfirmRequestEvent(event: Extract<ServerWsEvent, { type: 'confirm.request' }>): void {
    this.pendingConfirmation = event.confirmation;
    this.sessionStatus = 'confirming';
    this.emitFloatingBarState();
  }

  private syncFromSnapshot(snapshot: ServerSessionSnapshot): void {
    this.sessionId = snapshot.sessionId;
    this.sessionStatus = snapshot.status;
    this.outputMode = snapshot.outputMode;
    this.topology = snapshot.topology;
    this.managedMcpPid = snapshot.managedMcpPid;
    this.turnCount = snapshot.turnCount;
    this.actionCount = snapshot.actionCount;
    if (snapshot.activeApp !== undefined) this.activeApp = snapshot.activeApp;
    this.syncHumanInterruptPidsAndWindow(snapshot.managedMcpPid, snapshot.status);
  }

  private handleSessionStateEvent(event: Extract<ServerWsEvent, { type: 'session.state' }>): void {
    if ((event.status === 'idle' || event.status === 'completed') && event.sessionId && this.sessionId && event.sessionId !== this.sessionId) {
      return;
    }
    this.sessionId = event.sessionId;
    this.sessionStatus = event.status;
    this.outputMode = event.outputMode;
    this.topology = event.topology;
    this.managedMcpPid = event.managedMcpPid;
    this.turnCount = event.turnCount;
    this.actionCount = event.actionCount;
    if (event.activeApp !== undefined) this.activeApp = event.activeApp;
    if (event.status !== 'confirming') this.pendingConfirmation = null;
    if (event.status === 'error' && event.reason) this.lastError = event.reason;

    this.syncHumanInterruptPidsAndWindow(event.managedMcpPid, event.status);

    if (event.status === 'idle' || event.status === 'completed') {
      this.cleanupLocalSession(true);
      return;
    }
    this.emitFloatingBarState();
  }

  private syncHumanInterruptPidsAndWindow(managedMcpPid: number | null, status: HandoffSessionStatus): void {
    const addon = this.deps.getAddon();
    if (!addon) return;
    const ignoredPids = managedMcpPid && managedMcpPid > 0 ? [this.processPid, managedMcpPid] : [this.processPid];
    safeCall(() => addon.updateHumanInterruptIgnoredPids(ignoredPids));
    safeCall(() => addon.setHumanInterruptActuationWindow(status === 'acting'));
  }

  private playTtsAudio(event: Extract<ServerWsEvent, { type: 'tts.audio' }>): void {
    this.cancelTtsPlayback();
    if (this.outputMode !== 'voice') return;

    if (event.audioBase64 && event.mimeType) {
      this.ttsPlaying = true;
      this.setMicVadDucked(true);
      this.deps.floatingBar.sendCommand('handoff-tts-play', {
        audioBase64: event.audioBase64,
        mimeType: event.mimeType,
        sessionId: event.sessionId,
      });
      this.ttsFallbackTimer = setTimeout(() => this.notifyTtsPlaybackEnded(), TTS_FALLBACK_UNDUCK_MS);
      return;
    }

    if (event.speakLocallyText?.trim()) {
      const child = this.spawnLocalSpeech(event.speakLocallyText.trim());
      if (!child) return;
      this.activeSpeechProc = child;
      this.ttsPlaying = true;
      this.setMicVadDucked(true);
      const onFinish = () => {
        if (this.activeSpeechProc !== child) return;
        this.activeSpeechProc = null;
        this.ttsPlaying = false;
        this.setMicVadDucked(false);
      };
      child.once('exit', onFinish);
      child.once('error', onFinish);
    }
  }

  private cancelTtsPlayback(): void {
    this.clearTtsFallbackTimer();
    const proc = this.activeSpeechProc;
    this.activeSpeechProc = null;
    if (proc) safeCall(() => void proc.kill());
    if (this.ttsPlaying) {
      this.deps.floatingBar.sendCommand('handoff-tts-stop');
    }
    this.ttsPlaying = false;
    this.setMicVadDucked(false);
  }

  private clearTtsFallbackTimer(): void {
    if (this.ttsFallbackTimer) {
      clearTimeout(this.ttsFallbackTimer);
      this.ttsFallbackTimer = null;
    }
  }

  private setMicVadDucked(ducked: boolean): void {
    const addon = this.deps.getAddon();
    if (!addon) return;
    safeCall(() => addon.setMicVadDucked(ducked));
  }

  private maybeNotifyBargeIn(timestampMs = Date.now()): void {
    if (this.sessionStatus !== 'acting' && this.sessionStatus !== 'thinking') return;
    this.sendWs({ type: 'human.interrupt', source: 'barge_in', timestampMs });
  }

  private async beginPttMicCapture(): Promise<{ ok: boolean }> {
    const addon = this.deps.getAddon();
    if (!addon) return { ok: false };
    const granted = this.deps.ensureMicPermission ? await this.deps.ensureMicPermission() : true;
    if (!granted) return { ok: false };

    const dir = allocateHandoffStagingDir('lilka-handoff-ptt');
    const audioPath = path.join(dir, `${Date.now()}-${randomUUID()}.wav`);
    try {
      addon.startMicCapture(audioPath, this.deps.getConfig()?.preferredMicDevice ?? null);
      this.pttActive = true;
      this.pttAudioPath = audioPath;
      this.sessionStatus = 'listening';
      this.emitFloatingBarState();
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  private cancelActivePttMic(): void {
    const audioPath = this.pttAudioPath;
    this.pttActive = false;
    this.pttAudioPath = null;
    this.stopMicCaptureSafely();
    if (audioPath) void unlink(audioPath).catch(() => undefined);
  }

  private stopMicCaptureSafely(): {
    durationMs: number;
    sampleCount: number;
    digitalSilence: boolean;
  } | null {
    const addon = this.deps.getAddon();
    if (!addon) return null;
    try {
      return JSON.parse(addon.stopMicCaptureJson()) as {
        durationMs: number;
        sampleCount: number;
        digitalSilence: boolean;
      };
    } catch {
      return null;
    }
  }

  private submitAudioFileTurn(audioPath: string, durationMs?: number): void {
    const frame = this.grabLatestFrame();
    const activeApp = this.readActiveApp() ?? this.activeApp;
    this.sendWs({
      type: 'input.audio_file',
      audioPath,
      ...(durationMs !== undefined ? { durationMs } : {}),
      activeApp,
      ...(frame
        ? {
            frameJpegBase64: frame.base64,
            frameWidth: frame.width,
            frameHeight: frame.height,
          }
        : {}),
    });
    this.sessionStatus = 'thinking';
    this.emitFloatingBarState();
  }

  private readActiveApp(): HandoffActiveAppContext | null {
    const addon = this.deps.getAddon();
    if (!addon) return null;
    const parsed = parseJsonSafe<Partial<HandoffActiveAppContext> | null>(addon.readActiveAppContextJson(), null);
    if (!parsed || (!parsed.bundleId && !parsed.appName)) return null;
    return {
      bundleId: parsed.bundleId ?? '',
      appName: parsed.appName ?? 'macOS',
      pid: parsed.pid ?? 0,
    };
  }

  private grabLatestFrame(): NativeLiveFrame | null {
    const addon = this.deps.getAddon();
    if (!addon) return null;
    try {
      const frame = parseJsonSafe<Partial<NativeLiveFrame> | null>(addon.grabLiveFrameJpegJson(LIVE_FRAME_MAX_WIDTH, LIVE_FRAME_QUALITY, null), null);
      if (!frame?.base64 || !frame.width || !frame.height) return null;
      return { base64: frame.base64, width: frame.width, height: frame.height };
    } catch {
      return null;
    }
  }

  private setInkModeInternal(active: boolean): void {
    this.inkMode = active;
    if (active) this.ensureOverlayShown();
    if (this.overlayVisible) this.deps.drawingOverlay.setInteractive(active);
  }

  private sendWs(message: HandoffClientWsMessage): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN_READY_STATE) return;
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      // Ignore write failures on closing socket.
    }
  }

  private buildFloatingBarTopologyDetail(): {
    topologyId: string;
    topologyLabel: string;
    activePieces: HandoffPieceId[];
  } {
    if (!this.topology) {
      return {
        topologyId: 'unconfigured',
        topologyLabel: 'Handoff',
        activePieces: [],
      };
    }
    return {
      topologyId: this.topology.topologyId,
      topologyLabel: this.topology.label,
      activePieces: this.topology.activePieces,
    };
  }

  private buildFloatingBarDetail(): Record<string, unknown> {
    const topo = this.buildFloatingBarTopologyDetail();
    return {
      sessionId: this.sessionId,
      status: this.sessionStatus,
      outputMode: this.outputMode,
      voiceInputMode: this.getHandoffConfig().voiceInputMode,
      topologyId: topo.topologyId,
      topologyLabel: topo.topologyLabel,
      activePieces: topo.activePieces,
      replyText: this.lastReplyText,
      transcript: this.lastTranscript,
      errorMessage: this.lastError,
      degradedNotice: this.degradedNotice,
      pendingConfirmation: this.pendingConfirmation,
      inkMode: this.inkMode,
      inkMarkCount: this.pendingInkMarks.length,
      pttActive: this.pttActive,
      vadRunning: this.vadRunning,
      turnCount: this.turnCount,
      actionCount: this.actionCount,
      activeAppName: this.activeApp ? this.activeApp.appName : null,
    };
  }

  private emitFloatingBarState(): void {
    if (!this.active) return;
    const mode = STATUS_TO_FLOATING_MODE.get(this.sessionStatus) ?? 'handoff_ready';
    this.deps.setStatus(mode, this.buildFloatingBarDetail());
  }

  private cleanupLocalSession(notifyIdle: boolean): void {
    this.clearReconnectTimer();
    this.stopPollingLoops();
    if (this.pttActive) this.cancelActivePttMic();

    const addon = this.deps.getAddon();
    if (addon) {
      if (this.vadRunning) safeCall(() => addon.stopMicVadStream());
      safeCall(() => addon.setHumanInterruptActuationWindow(false));
      safeCall(() => addon.stopHumanInterruptWatch());
      safeCall(() => addon.stopLiveScreenWatch());
      safeCall(() => addon.setHotkeyHandoffActive(false));
    }
    this.vadRunning = false;

    const ws = this.ws;
    this.ws = null;
    if (ws) safeCall(() => ws.close());

    if (this.overlayVisible) {
      this.deps.drawingOverlay.sendHandoffTelemetry({
        kind: 'clear',
        tone: 'paused',
      });
      this.deps.drawingOverlay.clearCanvas();
      this.deps.drawingOverlay.hide();
    }
    this.overlayVisible = false;

    this.active = false;
    this.starting = false;
    this.sessionId = null;
    this.sessionStatus = 'idle';
    this.managedMcpPid = null;
    this.pendingConfirmation = null;
    this.inkMode = false;
    this.pendingInkMarks = [];

    if (notifyIdle) this.deps.setStatus('idle');
  }
}
