import { t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI, setPendingDesktopCaptureSource } from '@/client/lilka/lib/electron';
import type { DesktopSource } from '@/client/lilka/types/electron';

export interface AudioInput {
  deviceId: string;
  label: string;
}

export type DisplayAudioCapturePreference = 'include' | 'exclude';

type DisplayMediaAudioConstraints = MediaTrackConstraints & {
  systemAudio?: 'include' | 'exclude';
  windowAudio?: 'exclude' | 'window' | 'system';
  suppressLocalAudioPlayback?: boolean;
};

const MIME_CANDIDATES_ELECTRON = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'];
const MIME_CANDIDATES_BROWSER = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'];

export const MIN_RECORDING_BYTES = 1024;
const MAX_SOURCE_LABEL_LENGTH = 80;
const OPAQUE_LABEL_PATTERN = /^[A-Za-z0-9+/=_-]{40,}$/;

export function pickRecordingMimeType(isElectronEnv: boolean): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = isElectronEnv ? MIME_CANDIDATES_ELECTRON : MIME_CANDIDATES_BROWSER;
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function getDisplayMediaOptions(isElectronEnv: boolean, audioPreference: DisplayAudioCapturePreference = 'include'): DisplayMediaStreamOptions {
  if (audioPreference === 'exclude') return { video: true, audio: false };

  if (isElectronEnv) {
    // Electron's setDisplayMediaRequestHandler supplies desktop loopback when audio is requested.
    return { video: true, audio: true };
  }

  const audio: DisplayMediaAudioConstraints = {
    systemAudio: 'include',
    windowAudio: 'system',
    suppressLocalAudioPlayback: false,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };

  return { video: true, audio };
}

export function displaySourceFromTrack(track: MediaStreamTrack): DesktopSource {
  return {
    id: track.id,
    name: formatRecordingSourceLabel(track.label, uiText('components.shared.screen.28d63e')),
    thumbnail: '',
    appIcon: null,
    isScreen: true,
  };
}

export function formatRecordingSourceLabel(label: string | undefined, fallback: string): string {
  const normalized = label?.trim();
  if (!normalized) return fallback;
  if (normalized.length > MAX_SOURCE_LABEL_LENGTH || OPAQUE_LABEL_PATTERN.test(normalized)) return fallback;
  return normalized;
}

export function emptyRecordingError(isElectronEnv: boolean): string {
  return isElectronEnv
    ? uiText('projects.the.recording.is.empty.check.screen.recording.permission.and.f3302e')
    : uiText('projects.the.recording.is.empty.share.a.screen.or.tab.5aec03');
}

export async function captureDisplayStream(
  isElectronEnv: boolean,
  source: DesktopSource | null,
  audioPreference: DisplayAudioCapturePreference = 'include',
): Promise<MediaStream> {
  if (isElectronEnv && source) {
    const api = getElectronAPI();
    if (api?.setPendingDesktopCaptureSource) {
      await setPendingDesktopCaptureSource(source.id);
      try {
        return await navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(true, audioPreference));
      } catch (error) {
        await setPendingDesktopCaptureSource(null);
        throw error;
      }
    }

    const constraints = {
      audio: {
        mandatory: {
          chromeMediaSource: 'desktop',
        },
      },
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: source.id,
        },
      },
    } as MediaStreamConstraints;
    return navigator.mediaDevices.getUserMedia(constraints);
  }

  if (audioPreference === 'exclude') {
    return navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(false, 'exclude'));
  }

  try {
    return await navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(false, 'include'));
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) throw error;
    return navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(false, 'exclude'));
  }
}

export interface ComposedRecordingStream {
  output: MediaStream;
  rawStreams: MediaStream[];
  audioContext: AudioContext | null;
  videoCleanup?: () => void;
}

function computeGridLayout(count: number): { cols: number; rows: number } {
  if (count <= 1) return { cols: 1, rows: 1 };
  if (count === 2) return { cols: 2, rows: 1 };
  if (count <= 4) return { cols: 2, rows: 2 };
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return { cols, rows };
}

async function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return;
  await new Promise<void>((resolve, reject) => {
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error(uiText('projects.could.not.prepare.one.of.the.selected.windows.d6d92f')));
    };
    const cleanup = () => {
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onError);
  });
}

export function compositeDisplayVideoStreams(streams: MediaStream[], fps = 15): { stream: MediaStream; cleanup: () => void } {
  if (streams.length === 0) {
    throw new Error(uiText('projects.no.video.source.selected.c7d180'));
  }

  const videos = streams.map((stream) => {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    return video;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(uiText('projects.could.not.combine.the.selected.windows.5c9c2e'));
  }

  const { cols, rows } = computeGridLayout(streams.length);
  const cellWidth = 960;
  const cellHeight = 540;
  canvas.width = cellWidth * cols;
  canvas.height = cellHeight * rows;

  let rafId = 0;
  const draw = () => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < videos.length; index += 1) {
      const video = videos[index];
      if (!video) continue;
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = col * cellWidth;
      const y = row * cellHeight;
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        ctx.drawImage(video, x, y, cellWidth, cellHeight);
      }
    }
    rafId = requestAnimationFrame(draw);
  };

  const outputStream = canvas.captureStream(fps);
  let started = false;

  const start = async () => {
    await Promise.all(
      videos.map(async (video) => {
        await video.play();
        await waitForVideoReady(video);
      }),
    );
    if (started) return;
    started = true;
    draw();
  };

  void start();

  return {
    stream: outputStream,
    cleanup: () => {
      started = false;
      cancelAnimationFrame(rafId);
      for (const video of videos) {
        video.pause();
        video.srcObject = null;
      }
    },
  };
}

export async function captureDisplayStreams(
  isElectronEnv: boolean,
  sources: DesktopSource[],
  audioPreference: DisplayAudioCapturePreference = 'include',
): Promise<MediaStream[]> {
  if (sources.length === 0) {
    if (isElectronEnv) return [];
    return [await captureDisplayStream(false, null, audioPreference)];
  }

  const streams: MediaStream[] = [];
  for (const source of sources) {
    streams.push(await captureDisplayStream(isElectronEnv, source, audioPreference));
  }
  return streams;
}

export async function composeRecordingStream(displayStreams: MediaStream[], audioInputs: AudioInput[]): Promise<ComposedRecordingStream> {
  const rawStreams: MediaStream[] = [...displayStreams];
  const output = new MediaStream();

  if (displayStreams.length === 0) {
    throw new Error(uiText('projects.the.selected.source.did.not.return.video.c56cb3'));
  }

  let videoTrack: MediaStreamTrack;
  let videoCleanup: (() => void) | undefined;

  if (displayStreams.length === 1) {
    const firstVideoTrack = displayStreams[0]?.getVideoTracks()[0];
    if (!firstVideoTrack) {
      throw new Error(uiText('projects.the.selected.source.did.not.return.video.c56cb3'));
    }
    videoTrack = firstVideoTrack;
  } else {
    const composite = compositeDisplayVideoStreams(displayStreams);
    videoCleanup = composite.cleanup;
    const compositeVideoTrack = composite.stream.getVideoTracks()[0];
    if (!compositeVideoTrack) {
      composite.cleanup();
      throw new Error(uiText('projects.could.not.combine.video.from.the.selected.sources.42cd73'));
    }
    videoTrack = compositeVideoTrack;
    rawStreams.push(composite.stream);
  }

  if (!videoTrack) {
    throw new Error(uiText('projects.the.selected.source.did.not.return.video.c56cb3'));
  }
  output.addTrack(videoTrack);

  const displayAudioTracks =
    displayStreams.length <= 1 ? displayStreams.flatMap((stream) => stream.getAudioTracks()) : (displayStreams[0]?.getAudioTracks() ?? []);
  if (audioInputs.length === 0) {
    for (const track of displayAudioTracks) {
      output.addTrack(track);
    }
    return { output, rawStreams, audioContext: null, videoCleanup };
  }

  const audioContext = new AudioContext();
  const destination = audioContext.createMediaStreamDestination();

  for (const track of displayAudioTracks) {
    audioContext.createMediaStreamSource(new MediaStream([track])).connect(destination);
  }

  for (const input of audioInputs) {
    const micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: input.deviceId } } });
    rawStreams.push(micStream);
    audioContext.createMediaStreamSource(micStream).connect(destination);
  }

  const mixedTrack = destination.stream.getAudioTracks()[0];
  if (mixedTrack) {
    output.addTrack(mixedTrack);
  }

  return { output, rawStreams, audioContext, videoCleanup };
}

export function stopMediaRecorder(recorder: MediaRecorder, chunks: Blob[]): Promise<Blob> {
  return new Promise((resolve, reject) => {
    recorder.onerror = () => reject(new Error(uiText('projects.failed.to.finish.recording.b5a1b7')));
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
    };
    if (recorder.state === 'recording') {
      recorder.requestData();
    }
    recorder.stop();
  });
}
