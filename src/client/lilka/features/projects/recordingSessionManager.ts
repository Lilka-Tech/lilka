export type RecordingSessionState = 'idle' | 'recording' | 'saving' | 'error';

import { formatRecordingSourceLabel, getDisplayMediaOptions } from './lib/recordingCapture';

export type RecordingSource = { type: 'display' | 'audio'; label: string };

export type RecordingSessionSnapshot = {
  id: string;
  projectId: string;
  state: RecordingSessionState;
  elapsedMs: number;
  activeSources: RecordingSource[];
  error: string | null;
};

export type SaveRecordingPayload = {
  projectId: string;
  name: string;
  durationMs: number;
  blob: Blob;
  sources: RecordingSource[];
};

export type SaveRecordingFn = (payload: SaveRecordingPayload) => Promise<void>;

type SessionRuntime = {
  snapshot: RecordingSessionSnapshot;
  combinedStream: MediaStream;
  audioInputTracks: MediaStreamTrack[];
  recorder: MediaRecorder | null;
  chunks: Blob[];
  timer: ReturnType<typeof setInterval> | null;
  startTime: number;
  mimeType: string;
};

const RECORDER_MIME_CANDIDATES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  return RECORDER_MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? 'video/webm';
}

function pad(n: number) {
  return n.toString().padStart(2, '0');
}

function buildRecordingName() {
  const now = new Date();
  return `Recording ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

async function captureDisplayWithOptionalAudio(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(false, 'include'));
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) throw error;
    return navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(false, 'exclude'));
  }
}

class RecordingSessionManager {
  private sessions = new Map<string, SessionRuntime>();
  private listeners = new Set<() => void>();
  private saveFn: SaveRecordingFn | null = null;
  private version = 0;

  setSaveFn(fn: SaveRecordingFn | null) {
    this.saveFn = fn;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  getVersion() {
    return this.version;
  }

  private updateSnapshot(sessionId: string, patch: Partial<RecordingSessionSnapshot>) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime) return;
    runtime.snapshot = { ...runtime.snapshot, ...patch };
    this.emit();
  }

  getSnapshotsForProject(projectId: string): RecordingSessionSnapshot[] {
    return [...this.sessions.values()].map((runtime) => runtime.snapshot).filter((snapshot) => snapshot.projectId === projectId);
  }

  getActiveSnapshots(): RecordingSessionSnapshot[] {
    return [...this.sessions.values()].map((runtime) => runtime.snapshot).filter((snapshot) => snapshot.state === 'recording' || snapshot.state === 'saving');
  }

  getSnapshot(sessionId: string): RecordingSessionSnapshot | null {
    return this.sessions.get(sessionId)?.snapshot ?? null;
  }

  createSession(projectId: string): string {
    const id = randomUUID();
    this.sessions.set(id, {
      snapshot: {
        id,
        projectId,
        state: 'idle',
        elapsedMs: 0,
        activeSources: [],
        error: null,
      },
      combinedStream: new MediaStream(),
      audioInputTracks: [],
      recorder: null,
      chunks: [],
      timer: null,
      startTime: 0,
      mimeType: pickRecorderMimeType(),
    });
    this.emit();
    return id;
  }

  removeSession(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime) return;
    if (runtime.snapshot.state === 'recording' || runtime.snapshot.state === 'saving') return;

    if (runtime.timer) clearInterval(runtime.timer);
    for (const track of runtime.combinedStream.getTracks()) track.stop();
    this.sessions.delete(sessionId);
    this.emit();
  }

  async addDisplaySource(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime || runtime.snapshot.state === 'saving') return;

    try {
      const stream = await captureDisplayWithOptionalAudio();
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        this.updateSnapshot(sessionId, { state: 'error', error: 'A fonte selecionada não retornou vídeo.' });
        return;
      }
      for (const track of stream.getTracks()) {
        runtime.combinedStream.addTrack(track);
        track.onended = () => {
          runtime.combinedStream.removeTrack(track);
          this.updateSnapshot(sessionId, {
            activeSources: runtime.snapshot.activeSources.filter((source) => source.label !== track.label),
          });
        };
      }
      const label = formatRecordingSourceLabel(videoTrack.label, 'Tela compartilhada');
      const displayAudioSources = stream.getAudioTracks().map((track) => ({
        type: 'audio' as const,
        label: `Áudio da tela: ${formatRecordingSourceLabel(track.label, 'sistema/aba')}`,
      }));
      this.updateSnapshot(sessionId, {
        activeSources: [...runtime.snapshot.activeSources, { type: 'display', label }, ...displayAudioSources],
        error: null,
      });
    } catch {
      /* user cancelled */
    }
  }

  async setAudioDevice(sessionId: string, deviceId: string | null) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime || runtime.snapshot.state === 'saving') return;

    for (const track of runtime.audioInputTracks) {
      track.stop();
      runtime.combinedStream.removeTrack(track);
    }
    runtime.audioInputTracks = [];

    const withoutAudio = runtime.snapshot.activeSources.filter((source) => source.type !== 'audio' || source.label.startsWith('Áudio da tela:'));
    if (!deviceId) {
      this.updateSnapshot(sessionId, { activeSources: withoutAudio });
      return;
    }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId } });
    for (const track of stream.getAudioTracks()) {
      runtime.combinedStream.addTrack(track);
      runtime.audioInputTracks.push(track);
    }
    const label = stream.getAudioTracks()[0]?.label ?? 'Microphone';
    this.updateSnapshot(sessionId, {
      activeSources: [...withoutAudio, { type: 'audio', label }],
    });
  }

  startRecording(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime || runtime.combinedStream.getTracks().length === 0) return;

    runtime.chunks = [];
    const recorder = new MediaRecorder(runtime.combinedStream, { mimeType: runtime.mimeType });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) runtime.chunks.push(event.data);
    };
    recorder.start(1000);
    runtime.recorder = recorder;
    runtime.startTime = Date.now();
    runtime.timer = setInterval(() => {
      this.updateSnapshot(sessionId, { elapsedMs: Date.now() - runtime.startTime });
    }, 1000);
    this.updateSnapshot(sessionId, { state: 'recording', elapsedMs: 0, error: null });
  }

  async stopRecording(sessionId: string) {
    const runtime = this.sessions.get(sessionId);
    if (!runtime?.recorder || runtime.recorder.state === 'inactive') return;

    this.updateSnapshot(sessionId, { state: 'saving' });
    if (runtime.timer) {
      clearInterval(runtime.timer);
      runtime.timer = null;
    }

    const recorder = runtime.recorder;
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });

    const blob = new Blob(runtime.chunks, { type: runtime.mimeType });
    const durationMs = Date.now() - runtime.startTime;
    const sources = [...runtime.snapshot.activeSources];

    try {
      if (!this.saveFn) throw new Error('Recording save handler unavailable');
      await this.saveFn({
        projectId: runtime.snapshot.projectId,
        name: buildRecordingName(),
        durationMs,
        blob,
        sources,
      });
      this.updateSnapshot(sessionId, { state: 'idle', elapsedMs: 0, error: null });
    } catch (err) {
      this.updateSnapshot(sessionId, {
        state: 'error',
        error: err instanceof Error ? err.message : 'Upload failed',
      });
    }
  }
}

export const recordingSessionManager = new RecordingSessionManager();

function randomUUID(): string {
  return crypto.randomUUID();
}
