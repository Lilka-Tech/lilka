import { describe, expect, it, mock } from 'bun:test';
import { join } from 'node:path';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;

const WHISPER_TINY_MODEL_ID = '11111111-1111-4111-8111-111111111111';
const mockWhisperDataSource = {
  getRepository: () => ({
    findOne: async ({ where }: { where: { id: string } }) =>
      where.id === WHISPER_TINY_MODEL_ID
        ? {
            id: WHISPER_TINY_MODEL_ID,
            name: 'tiny',
            interactionKind: 'transcription',
            provider: { id: '22222222-2222-4222-8222-222222222222', name: ProviderName.WHISPER_LOCAL },
          }
        : null,
  }),
} as any;

const ASSETS_DIR = join(import.meta.dir, '../../../../../../assets');
const AUDIO_PATH = join(ASSETS_DIR, 'audio-teste.ogg');
const VIDEO_PATH = join(ASSETS_DIR, 'video-teste.mov');

const service = new TranscriptionService(new FileValidationService(mockLogger));

// Real end-to-end runs against ffmpeg + local Whisper. The "tiny" model is used
// throughout to keep the suite fast; it's already exercised against real
// speech/video content recorded specifically for this test file.
describe('TranscriptionService — transcribeAudio (real ffmpeg + whisper)', () => {
  it('does not silently substitute base when persisted preferences cannot be read', async () => {
    const unavailable = new TranscriptionService(new FileValidationService(mockLogger), {
      execute: async () => {
        throw new Error('Synthetic database outage');
      },
    } as any);
    await expect(unavailable.getConfiguration()).rejects.toThrow('preferences are temporarily unavailable');
    await expect(unavailable.transcribeAudio({ path: AUDIO_PATH })).rejects.toThrow('preferences are temporarily unavailable');
  });
  it('uses the catalog Whisper model and language when the call omits overrides', async () => {
    const configured = new TranscriptionService(
      new FileValidationService(mockLogger),
      {
        execute: async () => ({ transcriptionModelId: WHISPER_TINY_MODEL_ID, transcriptionLanguage: 'pt' }),
      } as any,
      undefined,
      mockWhisperDataSource,
    );
    const result = await configured.transcribeAudio({ path: AUDIO_PATH });

    expect(result.model).toBe('tiny');
    expect(result.language).toBe('pt');
    expect(result.transcript.trim().length).toBeGreaterThan(0);
  }, 60_000);

  it('normalizes a configured BCP-47 region before passing the language to real Whisper', async () => {
    const configured = new TranscriptionService(
      new FileValidationService(mockLogger),
      {
        execute: async () => ({ transcriptionModelId: WHISPER_TINY_MODEL_ID, transcriptionLanguage: 'pt-BR' }),
      } as any,
      undefined,
      mockWhisperDataSource,
    );
    expect(await configured.getConfiguration()).toEqual({ backend: 'whisper-local', model: 'tiny', language: 'pt' });
    const result = await configured.transcribeAudio({ path: AUDIO_PATH });
    expect(result.language).toBe('pt');
    expect(result.transcript.trim().length).toBeGreaterThan(0);
  }, 60_000);

  it('transcribes a real audio file and returns a non-empty transcript with segments', async () => {
    const result = await service.transcribeAudio({ path: AUDIO_PATH, model: 'tiny' });

    expect(result.sourcePath).toBe(AUDIO_PATH);
    expect(result.model).toBe('tiny');
    expect(result.transcript.trim().length).toBeGreaterThan(0);
    expect(result.segments.length).toBeGreaterThan(0);
    expect(result.segments[0]).toEqual(
      expect.objectContaining({
        start: expect.any(Number),
        end: expect.any(Number),
        text: expect.any(String),
      }),
    );
    expect(result.language).toBeTruthy();
  }, 60_000);

  it('honors an explicit language hint', async () => {
    const result = await service.transcribeAudio({ path: AUDIO_PATH, model: 'tiny', language: 'pt' });
    expect(result.language).toBe('pt');
    expect(result.transcript.trim().length).toBeGreaterThan(0);
  }, 60_000);

  it('rejects an unsupported Whisper model before touching the filesystem', async () => {
    await expect(service.transcribeAudio({ path: AUDIO_PATH, model: 'giant-v9' as never })).rejects.toThrow(/Unsupported local transcription model/);
  });

  it('rejects a path that does not exist', async () => {
    await expect(service.transcribeAudio({ path: join(ASSETS_DIR, 'does-not-exist.ogg'), model: 'tiny' })).rejects.toThrow();
  });

  it('rejects a directory path (not a file)', async () => {
    await expect(service.transcribeAudio({ path: ASSETS_DIR, model: 'tiny' })).rejects.toThrow(/not a file/);
  });
});

describe('TranscriptionService — transcribeVideo (real ffmpeg + whisper)', () => {
  it('transcribes the soundtrack and reports video metadata in audio_only mode', async () => {
    const result = await service.transcribeVideo({ path: VIDEO_PATH, model: 'tiny', mode: 'audio_only' });

    expect(result.sourcePath).toBe(VIDEO_PATH);
    expect(result.mode).toBe('audio_only');
    expect(result.metadata.hasVideo).toBe(true);
    expect(result.metadata.hasAudio).toBe(true);
    expect(result.metadata.width).toBe(1920);
    expect(result.metadata.height).toBe(1080);
    expect(result.metadata.durationSeconds).toBeGreaterThan(0);
    expect(result.transcript?.trim().length ?? 0).toBeGreaterThan(0);
    expect(result.segments.length).toBeGreaterThan(0);
    expect(result.frames).toEqual([]);
  }, 60_000);

  it('extracts real JPEG frames in audio_and_frames mode', async () => {
    const result = await service.transcribeVideo({ path: VIDEO_PATH, model: 'tiny', mode: 'audio_and_frames', maxFrames: 3 });

    expect(result.mode).toBe('audio_and_frames');
    expect(result.frames.length).toBeGreaterThan(0);
    expect(result.frames.length).toBeLessThanOrEqual(3);
    for (const frame of result.frames) {
      expect(frame.type).toBe('image');
      expect(frame.mimeType).toBe('image/jpeg');
      expect(frame.data.length).toBeGreaterThan(0);
      // Valid base64 JPEG data starts with the "/9j/" marker once decoded from base64.
      expect(Buffer.from(frame.data, 'base64').subarray(0, 3).toString('hex')).toBe('ffd8ff');
    }
  }, 60_000);

  it('rejects a file with no video stream, pointing to transcribe_audio instead', async () => {
    await expect(service.transcribeVideo({ path: AUDIO_PATH, model: 'tiny' })).rejects.toThrow(/does not contain a video stream/);
  });

  it('rejects an unsupported Whisper model before probing the file', async () => {
    await expect(service.transcribeVideo({ path: VIDEO_PATH, model: 'giant-v9' as never })).rejects.toThrow(/Unsupported local transcription model/);
  });

  it('rejects a path that does not exist', async () => {
    await expect(service.transcribeVideo({ path: join(ASSETS_DIR, 'does-not-exist.mov'), model: 'tiny' })).rejects.toThrow();
  });
});
