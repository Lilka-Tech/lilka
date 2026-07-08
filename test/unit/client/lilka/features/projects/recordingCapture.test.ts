import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import {
  captureDisplayStream,
  captureDisplayStreams,
  composeRecordingStream,
  displaySourceFromTrack,
  emptyRecordingError,
  getDisplayMediaOptions,
  pickRecordingMimeType,
} from '@/client/lilka/features/projects/lib/recordingCapture';

class MockMediaStreamTrack {
  kind: string;
  id: string;
  label: string;

  constructor(kind: string, id: string, label: string) {
    this.kind = kind;
    this.id = id;
    this.label = label;
  }
}

class MockMediaStream {
  private tracks: MockMediaStreamTrack[];

  constructor(tracks: MockMediaStreamTrack[] = []) {
    this.tracks = tracks;
  }

  getVideoTracks() {
    return this.tracks.filter((track) => track.kind === 'video') as unknown as MediaStreamTrack[];
  }

  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === 'audio') as unknown as MediaStreamTrack[];
  }

  addTrack(track: MediaStreamTrack) {
    this.tracks.push(track as unknown as MockMediaStreamTrack);
  }
}

class MockAudioContext {
  createMediaStreamDestination() {
    const track = new MockMediaStreamTrack('audio', 'mixed-audio', 'Mixed');
    const stream = new MockMediaStream([track]);
    return { stream };
  }

  createMediaStreamSource(_stream: MediaStream) {
    return { connect: () => {} };
  }

  close = mock(async () => {});
}

describe('recordingCapture', () => {
  const mediaDevices = {
    getUserMedia: mock(async () => new MockMediaStream() as unknown as MediaStream),
    getDisplayMedia: mock(async () => new MockMediaStream() as unknown as MediaStream),
  };

  beforeEach(() => {
    globalThis.MediaStream = MockMediaStream as unknown as typeof MediaStream;
    globalThis.AudioContext = MockAudioContext as unknown as typeof AudioContext;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { mediaDevices },
    });
    mediaDevices.getUserMedia.mockClear();
    mediaDevices.getDisplayMedia.mockClear();
  });

  describe('getDisplayMediaOptions', () => {
    it('enables tab audio in the browser', () => {
      expect(getDisplayMediaOptions(false)).toEqual({
        video: true,
        audio: {
          autoGainControl: false,
          echoCancellation: false,
          noiseSuppression: false,
          suppressLocalAudioPlayback: false,
          systemAudio: 'include',
          windowAudio: 'system',
        },
      });
    });

    it('requests desktop loopback audio in Electron', () => {
      expect(getDisplayMediaOptions(true)).toEqual({ video: true, audio: true });
    });

    it('can disable display audio in Electron', () => {
      expect(getDisplayMediaOptions(true, 'exclude')).toEqual({ video: true, audio: false });
    });
  });

  describe('displaySourceFromTrack', () => {
    it('uses the track label when available', () => {
      const track = { id: 'track-1', label: 'Aba do Chrome' } as MediaStreamTrack;
      expect(displaySourceFromTrack(track)).toEqual({
        id: 'track-1',
        name: 'Aba do Chrome',
        thumbnail: '',
        appIcon: null,
        isScreen: true,
      });
    });

    it('falls back to a generic label', () => {
      const track = { id: 'track-2', label: '' } as MediaStreamTrack;
      expect(displaySourceFromTrack(track).name).toBe('Tela compartilhada');
    });
  });

  describe('emptyRecordingError', () => {
    it('mentions screen-recording permission on Electron', () => {
      expect(emptyRecordingError(true)).toContain('Gravação de Tela');
    });

    it('mentions sharing a tab in the browser', () => {
      expect(emptyRecordingError(false)).toContain('Compartilhe uma tela ou aba');
    });
  });

  describe('pickRecordingMimeType', () => {
    const originalMediaRecorder = globalThis.MediaRecorder;

    afterEach(() => {
      globalThis.MediaRecorder = originalMediaRecorder;
    });

    it('prefers vp8 with opus in Electron', () => {
      globalThis.MediaRecorder = class {
        static isTypeSupported(type: string) {
          return type.startsWith('video/webm;codecs=vp8');
        }
      } as typeof MediaRecorder;

      expect(pickRecordingMimeType(true)).toBe('video/webm;codecs=vp8,opus');
    });

    it('prefers vp9 in the browser when supported', () => {
      globalThis.MediaRecorder = class {
        static isTypeSupported(type: string) {
          return type.includes('vp9') || type === 'video/webm';
        }
      } as typeof MediaRecorder;

      expect(pickRecordingMimeType(false)).toBe('video/webm;codecs=vp9,opus');
    });
  });

  describe('composeRecordingStream', () => {
    it('passes display audio through when no microphones are selected', async () => {
      const displayStream = new MockMediaStream([
        new MockMediaStreamTrack('video', 'video-1', 'Tela'),
        new MockMediaStreamTrack('audio', 'audio-1', 'Aba'),
      ]) as unknown as MediaStream;

      const composed = await composeRecordingStream([displayStream], []);

      expect(composed.output.getVideoTracks()).toHaveLength(1);
      expect(composed.output.getAudioTracks()).toHaveLength(1);
      expect(composed.audioContext).toBeNull();
    });

    it('mixes microphone input with the captured display stream', async () => {
      const displayStream = new MockMediaStream([new MockMediaStreamTrack('video', 'video-1', 'Tela')]) as unknown as MediaStream;

      const composed = await composeRecordingStream([displayStream], [{ deviceId: 'mic-1', label: 'Microfone' }]);

      expect(composed.output.getVideoTracks()).toHaveLength(1);
      expect(composed.output.getAudioTracks()).toHaveLength(1);
      expect(composed.audioContext).not.toBeNull();
      expect(mediaDevices.getUserMedia).toHaveBeenCalledWith({
        audio: { deviceId: { exact: 'mic-1' } },
      });
    });
  });

  describe('captureDisplayStreams', () => {
    it('captures a single browser display when no sources are provided', async () => {
      mediaDevices.getDisplayMedia = mock(
        async () => new MockMediaStream([new MockMediaStreamTrack('video', 'shared-tab', 'Aba compartilhada')]) as unknown as MediaStream,
      );

      const streams = await captureDisplayStreams(false, []);

      expect(streams).toHaveLength(1);
      expect(streams[0]?.getVideoTracks()[0]?.label).toBe('Aba compartilhada');
    });
  });

  describe('captureDisplayStream', () => {
    it('uses native getDisplayMedia in the browser with tab audio enabled', async () => {
      mediaDevices.getDisplayMedia = mock(async (options?: DisplayMediaStreamOptions) => {
        (globalThis as { lastDisplayMediaOptions?: DisplayMediaStreamOptions }).lastDisplayMediaOptions = options;
        return new MockMediaStream([new MockMediaStreamTrack('video', 'shared-tab', 'Aba compartilhada')]) as unknown as MediaStream;
      });

      const stream = await captureDisplayStream(false, null);

      expect(stream.getVideoTracks()[0]?.label).toBe('Aba compartilhada');
      expect((globalThis as { lastDisplayMediaOptions?: DisplayMediaStreamOptions }).lastDisplayMediaOptions).toEqual({
        video: true,
        audio: {
          autoGainControl: false,
          echoCancellation: false,
          noiseSuppression: false,
          suppressLocalAudioPlayback: false,
          systemAudio: 'include',
          windowAudio: 'system',
        },
      });
    });
  });
});
