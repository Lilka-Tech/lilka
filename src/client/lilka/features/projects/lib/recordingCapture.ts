import { getElectronAPI, setPendingDesktopCaptureSource } from '@/client/lilka/lib/electron';
import type { DesktopSource } from '@/client/lilka/types/electron';
import type { DesktopSource } from '@/client/lilka/types/electron';

export interface AudioInput {
  deviceId: string;
  label: string;
}

const MIME_CANDIDATES_ELECTRON = ['video/webm;codecs=vp8', 'video/webm;codecs=vp8,opus', 'video/webm'];
const MIME_CANDIDATES_BROWSER = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'];

export const MIN_RECORDING_BYTES = 1024;

export function pickRecordingMimeType(isElectronEnv: boolean): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = isElectronEnv ? MIME_CANDIDATES_ELECTRON : MIME_CANDIDATES_BROWSER;
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function getDisplayMediaOptions(isElectronEnv: boolean): DisplayMediaStreamOptions {
  // Browser: allow tab/system audio when the user shares a tab with sound.
  // Electron: audio is mixed separately from selected microphones.
  return { video: true, audio: !isElectronEnv };
}

export function displaySourceFromTrack(track: MediaStreamTrack): DesktopSource {
  return {
    id: track.id,
    name: track.label || 'Tela compartilhada',
    thumbnail: '',
    appIcon: null,
    isScreen: true,
  };
}

export function emptyRecordingError(isElectronEnv: boolean): string {
  return isElectronEnv
    ? 'A gravação ficou vazia. Verifique a permissão de Gravação de Tela e tente novamente.'
    : 'A gravação ficou vazia. Compartilhe uma tela ou aba e aguarde alguns segundos antes de parar.';
}

export async function captureDisplayStream(isElectronEnv: boolean, source: DesktopSource | null): Promise<MediaStream> {
  if (isElectronEnv && source) {
    const api = getElectronAPI();
    if (api?.setPendingDesktopCaptureSource) {
      await setPendingDesktopCaptureSource(source.id);
      try {
        return await navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(true));
      } catch (error) {
        await setPendingDesktopCaptureSource(null);
        throw error;
      }
    }

    const constraints = {
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: source.id,
        },
      },
    } as MediaStreamConstraints;
    return navigator.mediaDevices.getUserMedia(constraints);
  }

  return navigator.mediaDevices.getDisplayMedia(getDisplayMediaOptions(false));
}

export interface ComposedRecordingStream {
  output: MediaStream;
  rawStreams: MediaStream[];
  audioContext: AudioContext | null;
}

export async function composeRecordingStream(displayStream: MediaStream, audioInputs: AudioInput[]): Promise<ComposedRecordingStream> {
  const rawStreams: MediaStream[] = [displayStream];
  const output = new MediaStream();

  const videoTrack = displayStream.getVideoTracks()[0];
  if (!videoTrack) {
    throw new Error('A fonte selecionada não retornou vídeo.');
  }
  output.addTrack(videoTrack);

  const displayAudioTracks = displayStream.getAudioTracks();
  if (audioInputs.length === 0) {
    for (const track of displayAudioTracks) {
      output.addTrack(track);
    }
    return { output, rawStreams, audioContext: null };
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

  return { output, rawStreams, audioContext };
}

export function stopMediaRecorder(recorder: MediaRecorder, chunks: Blob[]): Promise<Blob> {
  return new Promise((resolve, reject) => {
    recorder.onerror = () => reject(new Error('Falha ao finalizar a gravação.'));
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
    };
    if (recorder.state === 'recording') {
      recorder.requestData();
    }
    recorder.stop();
  });
}
