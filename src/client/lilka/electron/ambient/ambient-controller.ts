import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, desktopCapturer, ipcMain, screen, shell, systemPreferences } from 'electron';
import type { AmbientCaptureConfig } from '@/shared/models/ambient-capture.schema';
import type { HandoffOutputMode } from '@/shared/models/handoff.schema';
import { resolveBrowserAppBundleId } from '@/shared/models/meeting-catalog';
import { DrawingOverlayWindow } from './drawing-overlay';
import { type FloatingBarMode, type FloatingBarPayload, FloatingBarWindow } from './floating-bar';
import { HandoffDesktopController, type HandoffNativeAddon } from './handoff-controller';
import { mapRustHotkeyAction, type NormalizedHotkeyCommand } from './hotkey-dispatch';
import { type MeetingBrowserProbeResult, probeMeetingBrowserContext } from './meeting-browser-context';

interface NativeAddon extends HandoffNativeAddon {
  ping(): string;
  startHotkeyTap(configJson: string): void;
  stopHotkeyTap(): void;
  updateHotkeyConfig(configJson: string): void;
  setHotkeyAnnotateRecording(active: boolean): void;
  setHotkeyAnnotateDrawing(active: boolean): void;
  setHotkeyDictationActive(active: boolean): void;
  setHotkeyCaptureMode(active: boolean): void;
  drainCapturedKeysJson(): string;
  drainHotkeyEventsJson(): string;
  listAudioProcessesJson(): string;
  startScreenRecording(outputPath: string, displayId?: number | null, excludePid?: number | null): void;
  stopScreenRecordingJson(): string;
  pasteTextAtCursorJson(text: string, preserveClipboard?: boolean | null): string;
  copyTextToClipboard(text: string): void;
  beginAppleIntelligenceWarmth(instructions: string): number;
  endAppleIntelligenceWarmth(): number;
}

interface ActiveDictationState {
  tempAudioPath: string;
  startedAtMs: number;
  raw: boolean;
  appContext: { bundleId: string; appName: string; pid: number };
}

interface AnnotateStroke {
  t0Ms: number;
  t1Ms: number;
  tool: string;
  color: [number, number, number];
  width: number;
  fw?: number;
  fh?: number;
  points: [number, number][];
}

interface AnnotateClick {
  tMs: number;
  x: number;
  y: number;
  button: number;
}

interface AnnotateCandidateFrame {
  tMs: number;
  pngBase64: string;
  event?: string;
}

interface ActiveAnnotateState {
  startedAtMs: number;
  displayId: number;
  appName: string;
  videoPath: string;
  audioPath: string;
  hasNativeVideo: boolean;
  hasNativeAudio: boolean;
  drawing: boolean;
  strokes: AnnotateStroke[];
  clicks: AnnotateClick[];
  flags: Array<{ tMs: number }>;
  candidateFrames: AnnotateCandidateFrame[];
}

function buildManualMeetingPayload(
  activeApp: { bundleId: string; appName: string; pid: number },
  scopeBundleId: string | undefined,
  windowTitle: string | null,
) {
  const label = windowTitle ? windowTitle.slice(0, 80) : activeApp.appName || 'Sistema';
  return {
    providerKey: scopeBundleId ?? 'manual',
    scope: {
      mode: activeApp.pid > 0 ? 'app' : 'system',
      label,
      ...(scopeBundleId ? { bundleId: scopeBundleId } : {}),
      ...(activeApp.pid > 0 ? { pid: activeApp.pid } : {}),
      ...(windowTitle ? { windowTitle } : {}),
    },
  };
}

function loadNativeAddonInMain(): NativeAddon | null {
  if (process.platform !== 'darwin') return null;
  const candidates = [
    ...(process.env.LILKA_AMBIENT_NATIVE_PATH ? [path.resolve(process.env.LILKA_AMBIENT_NATIVE_PATH)] : []),
    ...(app.isPackaged ? [path.resolve(process.resourcesPath, 'runtime/native/ambient-capture.node')] : []),
    path.resolve(process.cwd(), 'output/native/ambient-capture/ambient-capture.node'),
    path.resolve(__dirname, '../../../../output/native/ambient-capture/ambient-capture.node'),
  ];
  const binary = candidates.find(existsSync);
  if (!binary) return null;
  try {
    return createRequire(path.resolve(__dirname, 'package.json'))(binary) as NativeAddon;
  } catch {
    return null;
  }
}

function readActiveAppContext(addon: NativeAddon | null): {
  bundleId: string;
  appName: string;
  pid: number;
} {
  try {
    const parsed = JSON.parse(addon?.readActiveAppContextJson() ?? '{}') as Partial<{ bundleId: string; appName: string; pid: number }>;
    return {
      bundleId: parsed.bundleId || '',
      appName: parsed.appName || 'macOS',
      pid: parsed.pid || 0,
    };
  } catch {
    return { bundleId: '', appName: 'macOS', pid: 0 };
  }
}

function parseSseDataLine(frame: string): {
  type: string;
  state?: FloatingBarMode;
  detail?: Record<string, unknown>;
} | null {
  const dataLine = frame
    .split('\n')
    .find((line) => line.startsWith('data:'))
    ?.slice(5)
    .trim();
  if (!dataLine) return null;
  try {
    return JSON.parse(dataLine) as {
      type: string;
      state?: FloatingBarMode;
      detail?: Record<string, unknown>;
    };
  } catch {
    return null;
  }
}

function allocateStagingPathSync(folder: string, filename: string): string {
  const dir = path.join(tmpdir(), folder);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, filename);
}

function hasMacMicrophoneGrantSync(): boolean {
  if (process.platform !== 'darwin') return true;
  return systemPreferences.getMediaAccessStatus('microphone') === 'granted';
}

async function ensureMacMicrophonePermission(): Promise<boolean> {
  if (process.platform !== 'darwin') return true;
  const status = systemPreferences.getMediaAccessStatus('microphone');
  if (status === 'granted') return true;
  if (status === 'not-determined') {
    return systemPreferences.askForMediaAccess('microphone');
  }
  return false;
}

export class AmbientDesktopController {
  private readonly floatingBar: FloatingBarWindow;
  private readonly drawingOverlay: DrawingOverlayWindow;
  private readonly handoff: HandoffDesktopController;
  private addon: NativeAddon | null = null;
  private currentState: FloatingBarPayload = { mode: 'idle' };
  private cachedConfig: AmbientCaptureConfig | null = null;
  private hotkeyTimer: ReturnType<typeof setInterval> | null = null;
  private capturePollTimer: ReturnType<typeof setInterval> | null = null;
  private passiveTimer: ReturnType<typeof setInterval> | null = null;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private toastHideTimer: ReturnType<typeof setTimeout> | null = null;
  private sseAbort: AbortController | null = null;
  private activeDictation: ActiveDictationState | null = null;
  private activeAnnotate: ActiveAnnotateState | null = null;
  private stopped = false;

  constructor(
    private readonly baseUrl: string,
    preloadPath: string,
    private readonly navigateMainWindow: (routePath: string) => void,
  ) {
    this.floatingBar = new FloatingBarWindow(preloadPath);
    this.drawingOverlay = new DrawingOverlayWindow(preloadPath);
    this.handoff = new HandoffDesktopController({
      baseUrl,
      getAddon: () => this.addon,
      getConfig: () => this.cachedConfig,
      refreshConfig: () => this.syncHotkeyConfigFromServer(),
      getActiveDisplayId: () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id,
      floatingBar: this.floatingBar,
      drawingOverlay: this.drawingOverlay,
      setStatus: (mode, detail) => this.setFloatingState(mode, detail),
      ensureMicPermission: () => this.verifyMicrophoneAccess(),
    });
  }

  start(): void {
    this.registerIpc();
    if (process.platform !== 'darwin') return;
    this.addon = loadNativeAddonInMain();
    void this.syncHotkeyConfigFromServer();
    this.startHotkeyPolling();
    this.startPassiveMeetingObserver();
    this.startMeterLoop();
    void this.connectSseLoop();
  }

  hideTransientWindows(): void {
    this.drawingOverlay.hide();
    this.floatingBar.hide();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.hotkeyTimer) clearInterval(this.hotkeyTimer);
    if (this.capturePollTimer) clearInterval(this.capturePollTimer);
    if (this.passiveTimer) clearInterval(this.passiveTimer);
    if (this.meterTimer) clearInterval(this.meterTimer);
    if (this.toastHideTimer) clearTimeout(this.toastHideTimer);
    this.hotkeyTimer = null;
    this.capturePollTimer = null;
    this.passiveTimer = null;
    this.meterTimer = null;
    this.toastHideTimer = null;
    this.sseAbort?.abort();
    this.handoff.dispose();
    this.cleanupActiveNativeSessions();
    try {
      this.addon?.stopHotkeyTap();
    } catch {
      // Ignore shutdown errors.
    }
    this.drawingOverlay.destroy();
    this.floatingBar.destroy();
    this.unregisterIpc();
  }

  private cleanupActiveNativeSessions(): void {
    if (this.activeDictation) {
      try {
        this.addon?.stopMicCaptureJson();
      } catch {
        // Ignore.
      }
      this.activeDictation = null;
    }
    if (this.activeAnnotate) {
      try {
        if (this.activeAnnotate.hasNativeVideo) this.addon?.stopScreenRecordingJson();
        if (this.activeAnnotate.hasNativeAudio) this.addon?.stopMicCaptureJson();
      } catch {
        // Ignore.
      }
      this.activeAnnotate = null;
    }
  }

  private maybeCopySavePrompt(mode: FloatingBarMode, detail?: Record<string, unknown>): void {
    if (mode !== 'save_destination') return;
    const prompt = detail?.clipboardPrompt;
    if (typeof prompt === 'string' && prompt.trim()) this.copyTextInMain(prompt);
  }

  private scheduleToastDismiss(mode: FloatingBarMode): void {
    if (mode !== 'result_toast' && mode !== 'error_toast') return;
    const ttl = mode === 'error_toast' ? 6000 : 4000;
    this.toastHideTimer = setTimeout(() => {
      if (this.currentState.mode === mode) this.setFloatingState('idle');
    }, ttl);
  }

  private broadcastStateToAppWindows(payload: FloatingBarPayload): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed() || !win.isResizable()) continue;
      try {
        win.webContents.send('ambient-floating-state', payload);
      } catch {
        // Ignore transient window teardown errors.
      }
    }
  }

  private setFloatingState(mode: FloatingBarMode, detail?: Record<string, unknown>): void {
    if (this.toastHideTimer) {
      clearTimeout(this.toastHideTimer);
      this.toastHideTimer = null;
    }
    this.currentState = { mode, ...(detail ? { detail } : {}) };
    this.maybeCopySavePrompt(mode, detail);
    this.floatingBar.showState(this.currentState);
    this.broadcastStateToAppWindows(this.currentState);
    this.scheduleToastDismiss(mode);
  }

  private copyTextInMain(text: string): void {
    try {
      this.addon?.copyTextToClipboard(text);
    } catch {
      // Ignore clipboard failure.
    }
  }

  private showErrorToast(message: string): void {
    this.setFloatingState('error_toast', { message });
  }

  private async syncHotkeyConfigFromServer(): Promise<void> {
    if (!this.addon) return;
    try {
      const config = (await this.callTrpcQuery('ambientCaptureRouter.getConfig')) as AmbientCaptureConfig | null;
      this.cachedConfig = config;
      if (!config || !config.enabled) {
        this.addon.stopHotkeyTap();
        return;
      }
      this.addon.startHotkeyTap(
        JSON.stringify({
          dictation: config.dictationHotkey,
          rawDictation: config.rawDictationHotkey,
          annotate: config.annotateHotkey,
          meetingToggle: config.meetingToggleHotkey,
          pasteLast: config.pasteLastHotkey,
          handoff: config.handoff?.hotkey ?? null,
          handoffVoice: config.handoff?.voiceHotkey ?? null,
          dictationMode: config.dictationMode,
        }),
      );
    } catch {
      setTimeout(() => {
        if (!this.stopped) void this.syncHotkeyConfigFromServer();
      }, 2500);
    }
  }

  private startHotkeyPolling(): void {
    if (!this.addon) return;
    this.hotkeyTimer = setInterval(() => {
      if (!this.addon) return;
      try {
        const events = JSON.parse(this.addon.drainHotkeyEventsJson()) as Array<{
          action: string;
        }>;
        for (const ev of events) {
          const command = mapRustHotkeyAction(ev.action);
          if (command && command !== 'ignore') {
            void this.executeHotkeyCommand(command).catch((err) => {
              this.showErrorToast(err instanceof Error ? err.message : 'Erro ao executar atalho.');
            });
          }
        }
      } catch {
        // Ignore transient polling failures.
      }
    }, 40);
  }

  private async executeHotkeyCommand(command: Exclude<NormalizedHotkeyCommand, 'ignore'>): Promise<void> {
    const handlers: Record<Exclude<NormalizedHotkeyCommand, 'ignore'>, () => Promise<unknown> | undefined> = {
      dictationStart: () => this.startDictation(false),
      dictationStartRaw: () => this.startDictation(true),
      dictationStop: () => this.stopDictation(),
      dictationCancel: () => this.cancelDictation(),
      annotateStart: () => this.startAnnotatedCapture(),
      annotateStop: () => this.stopAndFinalizeAnnotatedCapture(),
      annotateCancel: () => this.cancelAnnotatedCapture(),
      annotateDrawStart: () => {
        this.setAnnotateDrawing(true);
        return undefined;
      },
      annotateDrawEnd: () => {
        this.setAnnotateDrawing(false);
        return undefined;
      },
      meetingToggle: () => this.triggerMeetingToggle(),
      pasteLast: () => this.pasteLastFromMain(),
      handoffToggle: () => this.handoff.toggleSession(),
      handoffPttStart: () => this.handoff.startPtt(),
      handoffPttStop: () => this.handoff.stopPtt(),
      handoffPttToggle: () => this.handoff.togglePtt(),
      handoffInterruptTurn: () => {
        this.handoff.interruptTurn();
        return undefined;
      },
      handoffStop: () => this.handoff.stopSession(),
    };
    await handlers[command]();
  }

  private async pasteLastFromMain(): Promise<void> {
    const res = (await this.callTrpcMutation('ambientCaptureRouter.pasteLastDictation')) as { pasted?: boolean; text?: string | null } | null;
    if (res?.text && !res.pasted && this.addon) {
      this.pasteTextInMain(res.text);
    }
  }

  private pasteTextInMain(text: string): boolean {
    if (!this.addon || !text.trim()) return false;
    const preserve = this.cachedConfig?.preserveClipboard ?? true;
    try {
      this.addon.pasteTextAtCursorJson(text, preserve);
      return true;
    } catch {
      try {
        this.addon.copyTextToClipboard(text);
      } catch {
        // Ignore clipboard fallback error.
      }
      return false;
    }
  }

  private async verifyMicrophoneAccess(): Promise<boolean> {
    if (hasMacMicrophoneGrantSync()) return true;
    const granted = await ensureMacMicrophonePermission();
    if (!granted) {
      this.addon?.setHotkeyDictationActive(false);
      this.showErrorToast('Permissão de Microfone negada no macOS. Ative em Ajustes › Privacidade › Microfone.');
    }
    return granted;
  }

  private async startDictation(raw: boolean): Promise<void> {
    if (!this.addon || this.activeDictation || this.activeAnnotate || this.handoff.isActive()) return;
    if (!(await this.verifyMicrophoneAccess())) return;

    const tempAudioPath = allocateStagingPathSync('lilka-dictation', `${Date.now()}-${randomUUID()}.wav`);
    const appContext = readActiveAppContext(this.addon);
    const micErr = this.tryStartNativeMic(tempAudioPath);
    if (micErr) {
      this.addon.setHotkeyDictationActive(false);
      this.showErrorToast(`Não foi possível abrir o microfone: ${micErr}`);
      return;
    }

    this.addon.setHotkeyDictationActive(true);
    this.activeDictation = {
      tempAudioPath,
      startedAtMs: Date.now(),
      raw,
      appContext,
    };
    this.setFloatingState('dictating', {
      raw,
      appName: appContext.appName,
      startedAtMs: this.activeDictation.startedAtMs,
    });
  }

  private async cancelDictation(): Promise<void> {
    const session = this.activeDictation;
    this.activeDictation = null;
    this.addon?.setHotkeyDictationActive(false);
    if (this.addon && session) {
      try {
        this.addon.stopMicCaptureJson();
      } catch {
        // Ignore stop errors on cancel.
      }
      await unlink(session.tempAudioPath).catch(() => undefined);
    }
    this.setFloatingState('idle');
  }

  private async stopDictation(): Promise<void> {
    const session = this.activeDictation;
    if (!session || !this.addon) {
      this.addon?.setHotkeyDictationActive(false);
      return;
    }
    this.activeDictation = null;
    this.addon.setHotkeyDictationActive(false);
    this.setFloatingState('processing', { kind: 'dictation' });

    const summary = this.stopMicSafely();
    if (!summary) {
      await unlink(session.tempAudioPath).catch(() => undefined);
      this.showErrorToast('Falha ao finalizar captura do microfone.');
      return;
    }
    if (summary.digitalSilence || summary.sampleCount < 1600) {
      await unlink(session.tempAudioPath).catch(() => undefined);
      this.showErrorToast('Nenhum áudio captado no microfone. Verifique o dispositivo e a permissão.');
      return;
    }

    await this.deliverDictationAudio(session, summary.durationMs);
  }

  private stopMicSafely(): {
    durationMs: number;
    sampleCount: number;
    digitalSilence: boolean;
  } | null {
    if (!this.addon) return null;
    try {
      return JSON.parse(this.addon.stopMicCaptureJson()) as {
        durationMs: number;
        sampleCount: number;
        digitalSilence: boolean;
      };
    } catch {
      return null;
    }
  }

  private async isOwnFocusedWindowEditable(): Promise<boolean> {
    const focused = BrowserWindow.getFocusedWindow();
    if (!focused || focused.isDestroyed()) return false;
    try {
      const editable = await focused.webContents.executeJavaScript(
        `(() => {
          const el = document.activeElement;
          if (!el) return false;
          const tag = el.tagName;
          if (tag === 'TEXTAREA') return !el.readOnly && !el.disabled;
          if (tag === 'INPUT') {
            const nonText = new Set(['button','submit','reset','checkbox','radio','file','image','range','color']);
            return !nonText.has((el.type || 'text').toLowerCase()) && !el.readOnly && !el.disabled;
          }
          if (el.isContentEditable) return true;
          return Boolean(el.closest?.('.monaco-editor, [contenteditable="true"], [role="textbox"]'));
        })()`,
      );
      return editable === true;
    } catch {
      return false;
    }
  }

  private async deliverDictationAudio(session: ActiveDictationState, durationMs: number): Promise<void> {
    try {
      const response = await fetch(`${this.baseUrl}/api/ambient/dictation/audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioPath: session.tempAudioPath,
          durationMs: durationMs || Date.now() - session.startedAtMs,
          raw: session.raw,
          autoPaste: false,
          appContext: session.appContext,
        }),
      });
      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        this.showErrorToast(errBody.error || `Falha na transcrição (HTTP ${response.status}).`);
        return;
      }
      const outcome = (await response.json()) as {
        entry?: { processedText?: string };
      };
      const text = outcome.entry?.processedText?.trim();
      if (!text) {
        this.showErrorToast('Nenhuma fala reconhecida no áudio.');
        return;
      }
      const currentApp = readActiveAppContext(this.addon);
      const isOwnAppFocused = currentApp.pid === process.pid;
      const shouldPasteAtCursor = !isOwnAppFocused || (await this.isOwnFocusedWindowEditable());
      if (!shouldPasteAtCursor) {
        this.copyTextInMain(text);
        this.setFloatingState('result_toast', {
          kind: 'dictation',
          message: 'Ditado copiado (Cmd+V) ✓',
        });
        return;
      }
      const pasted = this.pasteTextInMain(text);
      if (pasted) {
        this.setFloatingState('result_toast', {
          kind: 'dictation',
          message: 'Ditado transcrito e colado ✓',
        });
      } else {
        this.showErrorToast('Texto copiado — ative Acessibilidade para colar automático.');
      }
    } catch (err) {
      await unlink(session.tempAudioPath).catch(() => undefined);
      this.showErrorToast(err instanceof Error ? err.message : 'Erro ao enviar áudio para transcrição.');
    }
  }

  private async startAnnotatedCapture(): Promise<void> {
    if (!this.addon || this.activeAnnotate || this.activeDictation || this.handoff.isActive()) return;
    const micGranted = await ensureMacMicrophonePermission();
    const { displayId } = this.drawingOverlay.showOnActiveDisplay();
    const activeApp = readActiveAppContext(this.addon);
    const id = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const videoPath = allocateStagingPathSync('lilka-annotate', `${id}.mp4`);
    const audioPath = allocateStagingPathSync('lilka-annotate', `${id}.wav`);

    const hasNativeVideo = this.tryStartNativeScreenRecording(videoPath, displayId);
    const hasNativeAudio = micGranted ? this.tryStartNativeMic(audioPath) === null : false;

    this.activeAnnotate = {
      startedAtMs: Date.now(),
      displayId,
      appName: activeApp.appName || 'macOS',
      videoPath,
      audioPath,
      hasNativeVideo,
      hasNativeAudio,
      drawing: false,
      strokes: [],
      clicks: [],
      flags: [],
      candidateFrames: [],
    };
    this.addon.setHotkeyAnnotateRecording(true);
    this.addon.setHotkeyAnnotateDrawing(false);
    this.setFloatingState('annotating', {
      startedAtMs: this.activeAnnotate.startedAtMs,
      appName: this.activeAnnotate.appName,
      drawing: false,
    });
    void this.captureInstantCandidateFrame('start');
  }

  private tryStartNativeScreenRecording(videoPath: string, displayId: number): boolean {
    if (!this.addon) return false;
    try {
      this.addon.startScreenRecording(videoPath, displayId, process.pid);
      return true;
    } catch {
      return false;
    }
  }

  private tryStartNativeMic(audioPath: string): string | null {
    if (!this.addon) return 'Módulo nativo de áudio indisponível.';
    try {
      this.addon.startMicCapture(audioPath, this.cachedConfig?.preferredMicDevice ?? null);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }

  private setAnnotateDrawing(drawing: boolean): void {
    if (!this.activeAnnotate) return;
    this.activeAnnotate.drawing = drawing;
    this.drawingOverlay.setInteractive(drawing);
    this.addon?.setHotkeyAnnotateDrawing(drawing);
    this.setFloatingState('annotating', {
      ...this.currentState.detail,
      drawing,
    });
  }

  private releaseOverlayAndHotkeys(): void {
    this.drawingOverlay.clearCanvas();
    this.drawingOverlay.hide();
    this.addon?.setHotkeyAnnotateDrawing(false);
    this.addon?.setHotkeyAnnotateRecording(false);
  }

  private async cancelAnnotatedCapture(): Promise<void> {
    const session = this.activeAnnotate;
    this.activeAnnotate = null;
    this.releaseOverlayAndHotkeys();
    if (session && this.addon) {
      if (session.hasNativeVideo) {
        try {
          this.addon.stopScreenRecordingJson();
        } catch {
          // Ignore.
        }
      }
      if (session.hasNativeAudio) this.stopMicSafely();
      await unlink(session.videoPath).catch(() => undefined);
      await unlink(session.audioPath).catch(() => undefined);
    }
    this.setFloatingState('idle');
  }

  private stopNativeScreenSafely(): void {
    try {
      this.addon?.stopScreenRecordingJson();
    } catch {
      // Continue with captured candidate PNGs even if video finalization fails.
    }
  }

  private async resolveCapturedAudioPath(session: ActiveAnnotateState): Promise<string | null> {
    if (!session.hasNativeAudio) return null;
    const audioSummary = this.stopMicSafely();
    const usable = Boolean(audioSummary && !audioSummary.digitalSilence && existsSync(session.audioPath));
    if (usable) return session.audioPath;
    await unlink(session.audioPath).catch(() => undefined);
    return null;
  }

  private async collectAnnotatedMedia(session: ActiveAnnotateState): Promise<{ videoPath: string | null; audioPath: string | null }> {
    if (session.hasNativeVideo) this.stopNativeScreenSafely();
    const videoPath = session.hasNativeVideo && existsSync(session.videoPath) ? session.videoPath : null;
    const audioPath = await this.resolveCapturedAudioPath(session);
    return { videoPath, audioPath };
  }

  private async postAnnotatedFinalize(session: ActiveAnnotateState, media: { videoPath: string | null; audioPath: string | null }): Promise<unknown> {
    try {
      const response = await fetch(`${this.baseUrl}/api/ambient/captures/finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(90_000),
        body: JSON.stringify({
          appName: session.appName,
          durationMs: Math.max(1000, Date.now() - session.startedAtMs),
          videoPath: media.videoPath,
          audioPath: media.audioPath,
          strokes: session.strokes,
          clicks: session.clicks,
          flags: session.flags,
          candidateFrames: session.candidateFrames,
          backgroundAnalyses: true,
        }),
      });
      if (response.ok) {
        const result = (await response.json()) as {
          capture?: {
            id: string;
            title: string;
            bundlePath: string;
            keyframeCount: number;
          };
          clipboardPrompt?: string;
          copiedToClipboard?: boolean;
        };
        if (result.capture && this.currentState.mode !== 'save_destination') {
          this.setFloatingState('save_destination', {
            kind: 'capture',
            id: result.capture.id,
            title: result.capture.title,
            bundlePath: result.capture.bundlePath,
            clipboardPrompt: result.clipboardPrompt ?? '',
            copiedToClipboard: true,
            keyframeCount: result.capture.keyframeCount,
          });
        }
        return result;
      }
      const errBody = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      this.showErrorToast(errBody.error || `Falha ao salvar captura (HTTP ${response.status}).`);
      return { ok: false };
    } catch (err) {
      this.showErrorToast(err instanceof Error ? err.message : 'Erro ao processar captura anotada.');
      return { ok: false };
    } finally {
      if (this.currentState.mode === 'processing') {
        this.setFloatingState('idle');
      }
    }
  }

  private async stopAndFinalizeAnnotatedCapture(): Promise<unknown> {
    const session = this.activeAnnotate;
    if (!session) return { ok: false };
    this.activeAnnotate = null;
    // Immediately unlock clicks and hide overlay BEFORE waiting for encoders/network.
    this.releaseOverlayAndHotkeys();
    this.setFloatingState('processing', { kind: 'annotate' });
    const media = await this.collectAnnotatedMedia(session);
    return this.postAnnotatedFinalize(session, media);
  }

  private async captureInstantCandidateFrame(eventLabel: string): Promise<void> {
    if (!this.activeAnnotate || this.activeAnnotate.candidateFrames.length >= 36) return;
    try {
      const display = screen.getAllDisplays().find((d) => d.id === this.activeAnnotate?.displayId) ?? screen.getPrimaryDisplay();
      const scale = Math.min(2, Math.max(1, display.scaleFactor || 1));
      const rawW = Math.round(display.bounds.width * scale);
      const rawH = Math.round(display.bounds.height * scale);
      const capRatio = Math.min(1, 3840 / Math.max(1, rawW), 2160 / Math.max(1, rawH));
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.max(640, Math.round(rawW * capRatio)),
          height: Math.max(360, Math.round(rawH * capRatio)),
        },
      });
      const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
      if (!source || !this.activeAnnotate) return;
      this.activeAnnotate.candidateFrames.push({
        tMs: Math.max(0, Date.now() - this.activeAnnotate.startedAtMs),
        pngBase64: source.thumbnail.toPNG().toString('base64'),
        event: eventLabel,
      });
    } catch {
      // Ignore transient frame capture errors.
    }
  }

  private async triggerMeetingToggle(): Promise<void> {
    const status = (await this.callTrpcQuery('ambientCaptureRouter.getMeetingStatus')) as { active?: boolean } | null;
    if (status?.active) {
      await this.stopMeetingManual();
      return;
    }
    await this.startMeetingManual();
  }

  private async resolveManualMeetingScope(activeApp: { bundleId: string; appName: string; pid: number }) {
    const browserId = activeApp.bundleId ? resolveBrowserAppBundleId(activeApp.bundleId, activeApp.appName) : null;
    const probe = browserId
      ? await probeMeetingBrowserContext({ bundleId: browserId, appName: activeApp.appName }).catch(() => ({ browserUrl: null, windowTitle: null }))
      : { browserUrl: null, windowTitle: null };
    return buildManualMeetingPayload(activeApp, browserId ?? (activeApp.bundleId || undefined), probe.windowTitle);
  }

  private async startMeetingManual(): Promise<void> {
    const status = (await this.callTrpcQuery('ambientCaptureRouter.getMeetingStatus')) as { active?: boolean } | null;
    if (status?.active) return;
    await ensureMacMicrophonePermission();
    const payload = await this.resolveManualMeetingScope(readActiveAppContext(this.addon));
    await this.callTrpcMutation('ambientCaptureRouter.startMeeting', payload);
  }

  private async stopMeetingManual(): Promise<void> {
    const status = (await this.callTrpcQuery('ambientCaptureRouter.getMeetingStatus')) as { active?: boolean } | null;
    if (!status?.active) return;
    this.setFloatingState('processing', { kind: 'meeting' });
    await this.callTrpcMutation('ambientCaptureRouter.stopMeeting');
  }

  private startPassiveMeetingObserver(): void {
    if (!this.addon) return;
    this.passiveTimer = setInterval(async () => {
      if (!this.addon || this.stopped) return;
      await this.pollAudioProcessesOnce();
    }, 1000);
  }

  private async pollAudioProcessesOnce(): Promise<void> {
    if (!this.addon) return;
    try {
      const processes = JSON.parse(this.addon.listAudioProcessesJson()) as Array<{
        pid: number;
        bundleId: string;
        appName: string;
        isRunningInput: boolean;
        isRunningOutput: boolean;
      }>;
      const activeInputs = processes.filter((p) => p.isRunningInput || p.isRunningOutput);
      const isIdleMode = this.currentState.mode !== 'meeting_recording' && this.currentState.mode !== 'meeting_offer';
      if (activeInputs.length === 0 && isIdleMode) return;

      const probeByBrowser = new Map<string, Promise<MeetingBrowserProbeResult>>();
      const getBrowserProbe = (bundleId: string, appName: string): Promise<MeetingBrowserProbeResult> => {
        const canonicalBrowser = resolveBrowserAppBundleId(bundleId, appName);
        if (!canonicalBrowser) return Promise.resolve({ browserUrl: null, windowTitle: null });
        const existing = probeByBrowser.get(canonicalBrowser);
        if (existing) return existing;
        const pending = probeMeetingBrowserContext({ bundleId: canonicalBrowser, appName }).catch(() => ({
          browserUrl: null,
          windowTitle: null,
        }));
        probeByBrowser.set(canonicalBrowser, pending);
        return pending;
      };

      const enriched = await Promise.all(
        activeInputs.map(async (proc) => {
          const shouldProbeBrowser =
            (proc.isRunningInput || this.currentState.mode === 'meeting_recording') && Boolean(resolveBrowserAppBundleId(proc.bundleId, proc.appName));
          const probe = shouldProbeBrowser ? await getBrowserProbe(proc.bundleId, proc.appName) : { browserUrl: null, windowTitle: null };
          return {
            ...proc,
            browserUrl: probe.browserUrl,
            windowTitle: probe.windowTitle,
          };
        }),
      );
      await fetch(`${this.baseUrl}/api/ambient/meetings/observe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observations: enriched }),
      }).catch(() => undefined);
    } catch {
      // Ignore transient observer errors.
    }
  }

  private startMeterLoop(): void {
    this.meterTimer = setInterval(() => {
      this.tickMeterOnce();
    }, 75);
  }

  private tickMeterOnce(): void {
    if (this.handoff.isActive()) {
      const micRms = this.handoff.getCurrentMicRms();
      this.floatingBar.sendMeter({
        micRms,
        elapsedMs: Date.now() - this.handoff.getStartedAtMs(),
      });
      return;
    }
    if (this.activeDictation && this.addon) {
      const micRms = this.addon.currentMicRms();
      this.floatingBar.sendMeter({
        micRms,
        elapsedMs: Date.now() - this.activeDictation.startedAtMs,
      });
      return;
    }
    if (this.activeAnnotate && this.addon) {
      const micRms = this.activeAnnotate.hasNativeAudio ? this.addon.currentMicRms() : 0;
      this.floatingBar.sendMeter({
        micRms,
        elapsedMs: Date.now() - this.activeAnnotate.startedAtMs,
      });
      return;
    }
    if (this.currentState.mode === 'meeting_recording') {
      void fetch(`${this.baseUrl}/api/ambient/meter`, {
        signal: AbortSignal.timeout(400),
      })
        .then((res) =>
          res.ok
            ? (res.json() as Promise<{
                micRms: number;
                sourceRms: number;
                elapsedMs: number;
              }>)
            : null,
        )
        .then((meter) => {
          if (meter) this.floatingBar.sendMeter(meter);
        })
        .catch(() => undefined);
    }
  }

  private async connectSseLoop(): Promise<void> {
    while (!this.stopped) {
      await this.consumeSseOnce();
      if (!this.stopped) await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }

  private async consumeSseOnce(): Promise<void> {
    this.sseAbort = new AbortController();
    try {
      const response = await fetch(`${this.baseUrl}/api/ambient/events`, {
        headers: { accept: 'text/event-stream' },
        signal: this.sseAbort.signal,
      });
      if (!response.ok || !response.body) return;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!this.stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer = this.drainSseBuffer(buffer + decoder.decode(value, { stream: true }));
      }
    } catch {
      // Caller handles reconnect backoff.
    }
  }

  private drainSseBuffer(buffer: string): string {
    const frames = buffer.split('\n\n');
    const remainder = frames.pop() ?? '';
    for (const frame of frames) {
      const event = parseSseDataLine(frame);
      if (event?.type === 'ambient.state' && event.state) {
        if (event.detail?.feature === 'handoff' || this.handoff.isActive()) continue;
        this.setFloatingState(event.state, event.detail);
      } else if (event?.type === 'meeting.call_ended') {
        this.floatingBar.sendCommand('meeting-call-ended', event as Record<string, unknown>);
      }
    }
    return remainder;
  }

  private async dispatchTriggerAction(action: string, data?: Record<string, unknown>): Promise<unknown> {
    const handlers = new Map<string, () => Promise<unknown> | unknown>([
      ['dictation_start', () => this.startDictation(data?.raw === true).then(() => ({ ok: true }))],
      ['dictation_stop', () => this.stopDictation().then(() => ({ ok: true }))],
      ['dictation_cancel', () => this.cancelDictation().then(() => ({ ok: true }))],
      ['annotate_start', () => this.startAnnotatedCapture().then(() => ({ ok: true }))],
      ['annotate_stop', () => this.stopAndFinalizeAnnotatedCapture()],
      ['annotate_cancel', () => this.cancelAnnotatedCapture().then(() => ({ ok: true }))],
      [
        'annotate_toggle_pencil',
        () => {
          if (!this.activeAnnotate) return { ok: false };
          this.setAnnotateDrawing(!this.activeAnnotate.drawing);
          return { ok: true, drawing: this.activeAnnotate.drawing };
        },
      ],
      [
        'annotate_capture_frame',
        async () => {
          if (!this.activeAnnotate) return { ok: false };
          const tMs = Math.max(0, Date.now() - this.activeAnnotate.startedAtMs);
          this.activeAnnotate.flags.push({ tMs });
          await this.captureInstantCandidateFrame('flag');
          const flagCount = this.activeAnnotate?.flags.length ?? 0;
          if (this.activeAnnotate) {
            this.setFloatingState('annotating', {
              ...this.currentState.detail,
              flagCount,
              lastFlagAtMs: Date.now(),
            });
          }
          return { ok: true, flagCount };
        },
      ],
      [
        'annotate_clear',
        () => {
          this.drawingOverlay.clearCanvas();
          return { ok: true };
        },
      ],
      ['meeting_prompt', () => this.triggerMeetingToggle().then(() => ({ ok: true }))],
      ['meeting_start', () => this.startMeetingManual().then(() => ({ ok: true }))],
      ['meeting_stop', () => this.stopMeetingManual().then(() => ({ ok: true }))],
      ['handoff_toggle', () => this.handoff.toggleSession().then(() => ({ ok: true }))],
      ['handoff_start', () => this.handoff.startSession().then(() => ({ ok: true }))],
      ['handoff_stop', () => this.handoff.stopSession().then(() => ({ ok: true }))],
      [
        'hotkey_capture_start',
        () => {
          this.stopCapturePolling();
          if (this.addon) {
            try {
              this.addon.setHotkeyCaptureMode(true);
              this.startCapturePolling();
            } catch {
              try {
                this.addon.stopHotkeyTap();
              } catch {
                // Ignore tap pause errors.
              }
            }
          }
          return { ok: true };
        },
      ],
      [
        'hotkey_capture_end',
        async () => {
          this.stopCapturePolling();
          try {
            this.addon?.setHotkeyCaptureMode(false);
          } catch {
            // Ignore capture exit errors.
          }
          await this.syncHotkeyConfigFromServer();
          return { ok: true };
        },
      ],
      [
        'copy_text',
        () => {
          if (typeof data?.text === 'string') this.copyTextInMain(data.text);
          return { ok: true };
        },
      ],
      [
        'keep_global_capture',
        () => {
          const message = typeof data?.message === 'string' && data.message ? data.message : 'Salvo em ~/.agents · Prompt copiado';
          this.setFloatingState('result_toast', { message });
          return { ok: true };
        },
      ],
      [
        'hide_floating_bar',
        () => {
          // Never terminate an active Handoff session from transient toast/card dismiss timers;
          // Handoff stays active until the user explicitly stops it (`handoff_stop` / Finalizar).
          if (this.handoff.isActive()) return { ok: false };
          this.setFloatingState('idle');
          return { ok: true };
        },
      ],
      [
        'open_captures_library',
        () => {
          this.navigateMainWindow('/projects?view=captures');
          return { ok: true };
        },
      ],
    ]);
    return (await handlers.get(action)?.()) ?? { ok: false };
  }

  private registerIpc(): void {
    ipcMain.handle('ambient-get-state', () => this.currentState);
    ipcMain.handle('ambient-sync-config', async () => {
      await this.syncHotkeyConfigFromServer();
      return { ok: true };
    });
    ipcMain.handle('ambient-trigger-action', (_event, payload: { action: string; data?: Record<string, unknown> }) =>
      this.dispatchTriggerAction(payload.action, payload.data),
    );
    ipcMain.on('ambient-overlay-stroke', (_event, stroke: AnnotateStroke & { durationMs?: number }) => {
      if (this.handoff.isInkMode()) {
        this.handoff.recordInkStroke({
          tool: stroke.tool,
          points: stroke.points,
        });
        return;
      }
      if (!this.activeAnnotate) return;
      const endMs = Math.max(50, Date.now() - this.activeAnnotate.startedAtMs);
      const dur = typeof stroke.durationMs === 'number' && stroke.durationMs > 0 ? stroke.durationMs : 200;
      const startMs = Math.max(0, endMs - dur);
      this.activeAnnotate.strokes.push({
        t0Ms: stroke.t0Ms && stroke.t0Ms > 0 ? stroke.t0Ms : startMs,
        t1Ms: stroke.t1Ms && stroke.t1Ms > 0 ? stroke.t1Ms : endMs,
        tool: stroke.tool,
        color: stroke.color,
        width: stroke.width,
        fw: stroke.fw,
        fh: stroke.fh,
        points: stroke.points,
      });
      void this.captureInstantCandidateFrame('draw');
    });
    ipcMain.on('ambient-overlay-click', (_event, click: { x: number; y: number; button: number }) => {
      if (!this.activeAnnotate) return;
      this.activeAnnotate.clicks.push({
        tMs: Math.max(0, Date.now() - this.activeAnnotate.startedAtMs),
        x: click.x,
        y: click.y,
        button: click.button,
      });
    });
    ipcMain.handle('ambient-trash-path', async (_event, targetPath: string) => {
      if (!targetPath || !existsSync(targetPath)) return { trashed: false };
      await shell.trashItem(targetPath);
      return { trashed: true };
    });
    this.registerHandoffIpc();
  }

  private registerHandoffIpc(): void {
    ipcMain.handle('handoff-start', async () => ({
      ok: await this.handoff.startSession(),
    }));
    ipcMain.handle('handoff-stop', async () => {
      await this.handoff.stopSession();
      return { ok: true };
    });
    ipcMain.handle('handoff-toggle', () => this.handoff.toggleSession());
    ipcMain.handle('handoff-send-prompt', (_event, text: string) => this.handoff.sendTextPrompt(text));
    ipcMain.handle('handoff-approve-action', (_event, confirmationId: string) => this.handoff.approveConfirmation(confirmationId, true));
    ipcMain.handle('handoff-reject-action', (_event, confirmationId: string) => this.handoff.approveConfirmation(confirmationId, false));
    ipcMain.handle('handoff-set-output-mode', (_event, mode: HandoffOutputMode) => this.handoff.setOutputMode(mode));
    ipcMain.handle('handoff-toggle-pause', () => this.handoff.togglePause());
    ipcMain.handle('handoff-toggle-ink', () => this.handoff.toggleInkMode());
    ipcMain.handle('handoff-ptt-start', () => this.handoff.startPtt());
    ipcMain.handle('handoff-ptt-stop', () => this.handoff.stopPtt());
    ipcMain.handle('handoff-toggle-ptt', () => this.handoff.togglePtt());
    ipcMain.handle('handoff-set-focusable', (_event, focusable: boolean) => {
      this.floatingBar.setFocusableTemporarily(Boolean(focusable));
      return { ok: true };
    });
    ipcMain.handle('handoff-tts-ended', () => {
      this.handoff.notifyTtsPlaybackEnded();
      return { ok: true };
    });
  }

  private unregisterIpc(): void {
    ipcMain.removeHandler('ambient-get-state');
    ipcMain.removeHandler('ambient-sync-config');
    ipcMain.removeHandler('ambient-trigger-action');
    ipcMain.removeHandler('ambient-trash-path');
    ipcMain.removeAllListeners('ambient-overlay-stroke');
    ipcMain.removeAllListeners('ambient-overlay-click');
    this.unregisterHandoffIpc();
  }

  private unregisterHandoffIpc(): void {
    const channels = [
      'handoff-start',
      'handoff-stop',
      'handoff-toggle',
      'handoff-send-prompt',
      'handoff-approve-action',
      'handoff-reject-action',
      'handoff-set-output-mode',
      'handoff-toggle-pause',
      'handoff-toggle-ink',
      'handoff-ptt-start',
      'handoff-ptt-stop',
      'handoff-toggle-ptt',
      'handoff-set-focusable',
      'handoff-tts-ended',
    ];
    for (const channel of channels) ipcMain.removeHandler(channel);
  }

  private startCapturePolling(): void {
    this.stopCapturePolling();
    if (!this.addon) return;
    this.capturePollTimer = setInterval(() => {
      if (!this.addon) return;
      try {
        const captured = JSON.parse(this.addon.drainCapturedKeysJson()) as Array<{
          keyCode: number;
          command: boolean;
          option: boolean;
          control: boolean;
          shift: boolean;
          fn: boolean;
          isModifierOnly: boolean;
          cancelled: boolean;
        }>;
        for (const ev of captured) {
          for (const win of BrowserWindow.getAllWindows()) {
            if (win.isDestroyed() || !win.isResizable()) continue;
            try {
              win.webContents.send('ambient-hotkey-captured', ev);
            } catch {
              // Ignore teardown errors.
            }
          }
        }
      } catch {
        // Ignore transient capture polling errors.
      }
    }, 35);
  }

  private stopCapturePolling(): void {
    if (this.capturePollTimer) {
      clearInterval(this.capturePollTimer);
      this.capturePollTimer = null;
    }
  }

  private async callTrpcQuery(procedure: string, input?: unknown): Promise<unknown> {
    const query = input !== undefined ? `?input=${encodeURIComponent(JSON.stringify(input))}` : '';
    const res = await fetch(`${this.baseUrl}/trpc/${procedure}${query}`);
    if (!res.ok) throw new Error(`tRPC query ${procedure} failed (${res.status})`);
    const body = (await res.json()) as { result?: { data?: unknown } };
    return body?.result?.data ?? null;
  }

  private async callTrpcMutation(procedure: string, input?: unknown): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}/trpc/${procedure}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input ?? {}),
    });
    if (!res.ok) throw new Error(`tRPC mutation ${procedure} failed (${res.status})`);
    const body = (await res.json()) as { result?: { data?: unknown } };
    return body?.result?.data ?? null;
  }
}

export function focusMainWindowRoute(routePath: string): void {
  const mainWin = BrowserWindow.getAllWindows().find((win) => !win.isDestroyed() && win.isResizable());
  if (!mainWin) return;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
  mainWin.webContents.send('ambient-navigate', routePath);
}
