import { config } from '@/client/lilka/config';
import { t as uiText } from '@/client/lilka/i18n';
import { isElectron } from '@/client/lilka/lib/electron';
import type { DesktopSource } from '@/client/lilka/types/electron';
import {
  type AudioInput,
  captureDisplayStreams,
  composeRecordingStream,
  displaySourceFromTrack,
  emptyRecordingError,
  formatRecordingSourceLabel,
  MIN_RECORDING_BYTES,
  pickRecordingMimeType,
  stopMediaRecorder,
} from '../lib/recordingCapture';

export type { AudioInput } from '../lib/recordingCapture';

export type GlobalRecordingSessionState = 'idle' | 'recording' | 'paused' | 'saving' | 'error';

type CaptureSource = { type: 'display' | 'audio'; label: string };

export type GlobalRecordingSessionSnapshot = {
  id: string;
  projectId: string;
  state: GlobalRecordingSessionState;
  elapsedMs: number;
  label: string;
  error: string | null;
  displaySources: DesktopSource[];
  audioInputs: AudioInput[];
};

type SessionRuntime = {
  snapshot: GlobalRecordingSessionSnapshot;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  rawStreams: MediaStream[];
  outputStream: MediaStream | null;
  audioContext: AudioContext | null;
  videoCleanup: (() => void) | null;
  timer: ReturnType<typeof setInterval> | null;
  startTime: number;
  pausedTotalMs: number;
  pausedAt: number | null;
  captureSources: CaptureSource[];
  onSaved?: (recordingId: string) => void;
};

export type InvalidateRecordingsFn = (projectId: string) => Promise<void>;

function getBackendUrl(urlPath: string): string {
  const trpcUrl = config.trpcUrl;
  if (trpcUrl.startsWith('http')) {
    const origin = new URL(trpcUrl).origin;
    return `${origin}${urlPath}`;
  }
  if (typeof window !== 'undefined' && window.location.port === '5173') {
    return `http://localhost:3000${urlPath}`;
  }
  return urlPath;
}

function pad(n: number) {
  return n.toString().padStart(2, '0');
}

function buildRecordingName() {
  const now = new Date();
  return uiText('projects.recording.3661df', {
    value0: now.getFullYear(),
    value1: pad(now.getMonth() + 1),
    value2: pad(now.getDate()),
    value3: pad(now.getHours()),
    value4: pad(now.getMinutes()),
  });
}

class GlobalRecordingSessionManager {
  private sessions = new Map<string, SessionRuntime>();
  private listeners = new Set<() => void>();
  private invalidateRecordings: InvalidateRecordingsFn | null = null;
  private version = 0;

  setInvalidateRecordings(fn: InvalidateRecordingsFn | null) {
    this.invalidateRecordings = fn;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getVersion() {
    return this.version;
  }

  private emit() {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  private updateSnapshot(sessionId: string, patch: Partial<GlobalRecordingSessionSnapshot>) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime) return;
    runtime.snapshot = { ...runtime.snapshot, ...patch };
    this.emit();
  }

  private releaseStreams(runtime: SessionRuntime) {
    for (const stream of runtime.rawStreams) {
      for (const track of stream.getTracks()) track.stop();
    }
    runtime.rawStreams = [];
    if (runtime.outputStream) {
      for (const track of runtime.outputStream.getTracks()) track.stop();
      runtime.outputStream = null;
    }
    if (runtime.audioContext) {
      void runtime.audioContext.close().catch(() => {});
      runtime.audioContext = null;
    }
    if (runtime.videoCleanup) {
      runtime.videoCleanup();
      runtime.videoCleanup = null;
    }
  }

  private stopTimer(runtime: SessionRuntime) {
    if (runtime.timer) {
      clearInterval(runtime.timer);
      runtime.timer = null;
    }
  }

  private elapsedMs(runtime: SessionRuntime): number {
    if (runtime.snapshot.state === 'paused' && runtime.pausedAt !== null) {
      return Math.max(0, runtime.pausedAt - runtime.startTime - runtime.pausedTotalMs);
    }
    return Math.max(0, Date.now() - runtime.startTime - runtime.pausedTotalMs);
  }

  private startTimer(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime) return;
    this.stopTimer(runtime);
    runtime.timer = setInterval(() => {
      this.updateSnapshot(sessionId, { elapsedMs: this.elapsedMs(runtime) });
    }, 500);
  }

  getSnapshot(sessionId: string): GlobalRecordingSessionSnapshot | null {
    return this.sessions.get(sessionId)?.snapshot ?? null;
  }

  getActiveSnapshots(): GlobalRecordingSessionSnapshot[] {
    return [...this.sessions.values()]
      .map((runtime) => runtime.snapshot)
      .filter((snapshot) => snapshot.state === 'recording' || snapshot.state === 'paused' || snapshot.state === 'saving');
  }

  private createRuntime(sessionId: string, projectId: string, onSaved?: (recordingId: string) => void): SessionRuntime {
    return {
      snapshot: {
        id: sessionId,
        projectId,
        state: 'idle',
        elapsedMs: 0,
        label: uiText('projects.new.recording.7353bb'),
        error: null,
        displaySources: [],
        audioInputs: [],
      },
      recorder: null,
      chunks: [],
      rawStreams: [],
      outputStream: null,
      audioContext: null,
      videoCleanup: null,
      timer: null,
      startTime: 0,
      pausedTotalMs: 0,
      pausedAt: null,
      captureSources: [],
      onSaved,
    };
  }

  createSession(projectId: string, onSaved?: (recordingId: string) => void): string {
    const id = crypto.randomUUID();
    this.sessions.set(id, this.createRuntime(id, projectId, onSaved));
    this.emit();
    return id;
  }

  /** Restores an idle session when React remounts with an existing id (e.g. Strict Mode). */
  ensureSession(sessionId: string, projectId: string) {
    if (this.sessions.has(sessionId)) return;
    this.sessions.set(sessionId, this.createRuntime(sessionId, projectId));
    this.emit();
  }

  setOnSaved(sessionId: string, onSaved?: (recordingId: string) => void) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime) return;
    runtime.onSaved = onSaved;
  }

  removeSession(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime) return;
    if (runtime.snapshot.state === 'recording' || runtime.snapshot.state === 'paused' || runtime.snapshot.state === 'saving') return;
    this.stopTimer(runtime);
    this.releaseStreams(runtime);
    this.sessions.delete(sessionId);
    this.emit();
  }

  toggleDisplaySource(sessionId: string, source: DesktopSource) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime || runtime.snapshot.state === 'recording' || runtime.snapshot.state === 'paused' || runtime.snapshot.state === 'saving') return;

    const current = runtime.snapshot.displaySources;
    const next = current.some((entry) => entry.id === source.id) ? current.filter((entry) => entry.id !== source.id) : [...current, source];
    this.updateSnapshot(sessionId, { displaySources: next, error: null });
  }

  removeDisplaySource(sessionId: string, sourceId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime || runtime.snapshot.state === 'recording' || runtime.snapshot.state === 'paused' || runtime.snapshot.state === 'saving') return;
    this.updateSnapshot(sessionId, {
      displaySources: runtime.snapshot.displaySources.filter((entry) => entry.id !== sourceId),
      error: null,
    });
  }

  toggleAudioInput(sessionId: string, input: AudioInput) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime || runtime.snapshot.state === 'recording' || runtime.snapshot.state === 'paused' || runtime.snapshot.state === 'saving') return;

    const current = runtime.snapshot.audioInputs;
    const next = current.some((entry) => entry.deviceId === input.deviceId)
      ? current.filter((entry) => entry.deviceId !== input.deviceId)
      : [...current, input];
    this.updateSnapshot(sessionId, { audioInputs: next });
  }

  async startRecording(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime || runtime.snapshot.state === 'recording' || runtime.snapshot.state === 'paused' || runtime.snapshot.state === 'saving') return;

    const electron = isElectron();
    const { displaySources, audioInputs } = runtime.snapshot;

    if (displaySources.length === 0 && electron) {
      this.updateSnapshot(sessionId, { state: 'error', error: uiText('projects.select.at.least.one.screen.or.window.to.record.5dc61f') });
      return;
    }

    this.updateSnapshot(sessionId, { error: null });

    try {
      const displayStreams = await captureDisplayStreams(electron, displaySources);
      const primaryStream = displayStreams[0];
      const videoTrack = primaryStream?.getVideoTracks()[0];
      if (!videoTrack) throw new Error(uiText('projects.the.selected.source.did.not.return.video.c56cb3'));

      let nextDisplaySources = displaySources;
      if (!electron && displaySources.length === 0) {
        nextDisplaySources = [displaySourceFromTrack(videoTrack)];
        this.updateSnapshot(sessionId, { displaySources: nextDisplaySources });
      }

      const composed = await composeRecordingStream(displayStreams, audioInputs);
      runtime.rawStreams = composed.rawStreams;
      runtime.audioContext = composed.audioContext;
      runtime.videoCleanup = composed.videoCleanup ?? null;
      runtime.outputStream = composed.output;
      const outputVideoTrack = composed.output.getVideoTracks()[0] ?? videoTrack;

      runtime.captureSources = [
        ...nextDisplaySources.map((source) => ({ type: 'display' as const, label: source.name })),
        ...displayStreams.flatMap((stream) =>
          stream.getAudioTracks().map((track) => ({
            type: 'audio' as const,
            label: uiText('projects.screen.audio.a5d9c9', { value0: formatRecordingSourceLabel(track.label, 'sistema/aba') }),
          })),
        ),
        ...audioInputs.map((input) => ({ type: 'audio' as const, label: input.label })),
      ];

      const label =
        nextDisplaySources.length === 1
          ? (nextDisplaySources[0]?.name ?? outputVideoTrack.label ?? uiText('components.screen.dd2f48'))
          : uiText('projects.windows.cf5992', { value0: nextDisplaySources.length });

      outputVideoTrack.onended = () => {
        void this.stopRecording(sessionId);
      };

      const mimeType = pickRecordingMimeType(electron);
      const recorder = new MediaRecorder(composed.output, mimeType ? { mimeType } : undefined);
      runtime.chunks = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) runtime.chunks.push(event.data);
      };
      recorder.start(1000);

      runtime.recorder = recorder;
      runtime.startTime = Date.now();
      runtime.pausedTotalMs = 0;
      runtime.pausedAt = null;

      this.updateSnapshot(sessionId, {
        state: 'recording',
        elapsedMs: 0,
        label,
        displaySources: nextDisplaySources,
      });
      this.startTimer(sessionId);
    } catch (err) {
      this.releaseStreams(runtime);
      const isAbort = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'AbortError');
      this.updateSnapshot(sessionId, {
        state: 'error',
        error: isAbort
          ? uiText('components.capture.canceled.36de02')
          : err instanceof Error
            ? err.message
            : uiText('projects.failed.to.start.recording.ef002f'),
      });
    }
  }

  pauseRecording(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime?.recorder || runtime.snapshot.state !== 'recording') return;
    if (runtime.recorder.state !== 'recording') return;

    runtime.recorder.pause();
    runtime.pausedAt = Date.now();
    this.stopTimer(runtime);
    this.updateSnapshot(sessionId, { state: 'paused', elapsedMs: this.elapsedMs(runtime) });
  }

  resumeRecording(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime?.recorder || runtime.snapshot.state !== 'paused' || runtime.pausedAt === null) return;
    if (runtime.recorder.state !== 'paused') return;

    runtime.pausedTotalMs += Date.now() - runtime.pausedAt;
    runtime.pausedAt = null;
    runtime.recorder.resume();
    this.updateSnapshot(sessionId, { state: 'recording' });
    this.startTimer(sessionId);
  }

  async stopRecording(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime) return;

    this.stopTimer(runtime);
    const recorder = runtime.recorder;
    const electron = isElectron();

    if (!recorder || recorder.state === 'inactive') {
      this.releaseStreams(runtime);
      if (runtime.snapshot.state === 'recording' || runtime.snapshot.state === 'paused') {
        this.updateSnapshot(sessionId, { state: 'idle', elapsedMs: 0 });
      }
      return;
    }

    this.updateSnapshot(sessionId, { state: 'saving' });

    const blob = await stopMediaRecorder(recorder, runtime.chunks);
    runtime.chunks.length = 0;
    runtime.recorder = null;
    this.releaseStreams(runtime);

    if (blob.size < MIN_RECORDING_BYTES) {
      this.updateSnapshot(sessionId, {
        state: 'error',
        error: emptyRecordingError(electron),
      });
      return;
    }

    const durationMs = Math.max(1, this.elapsedMs(runtime));

    try {
      const name = buildRecordingName();
      const urlPath = `/api/recordings/upload/${runtime.snapshot.projectId}?name=${encodeURIComponent(name)}&durationMs=${durationMs}&sources=${encodeURIComponent(JSON.stringify([...runtime.captureSources]))}`;
      const response = await fetch(getBackendUrl(urlPath), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: blob,
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Upload failed with status ${response.status}`);
      }

      const saved = await response.json();
      await this.invalidateRecordings?.(runtime.snapshot.projectId);
      runtime.onSaved?.(saved.id);
      this.updateSnapshot(sessionId, { state: 'idle', elapsedMs: 0, error: null });
    } catch (err) {
      this.updateSnapshot(sessionId, {
        state: 'error',
        error: err instanceof Error ? err.message : uiText('projects.failed.to.save.recording.ccdce5'),
      });
    }
  }
}

export const globalRecordingSessionManager = new GlobalRecordingSessionManager();
