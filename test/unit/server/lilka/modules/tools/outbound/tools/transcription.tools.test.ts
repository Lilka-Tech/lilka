import { describe, expect, it, mock } from 'bun:test';
import { join } from 'node:path';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { TranscriptionToolsProvider } from '@/server/lilka/tools/outbound/tools/system/ai/transcription.tools';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;
const ASSETS_DIR = join(import.meta.dir, '../../../../../../../assets');
const AUDIO_PATH = join(ASSETS_DIR, 'audio-teste.ogg');
const VIDEO_PATH = join(ASSETS_DIR, 'video-teste.mov');

function buildRealProvider(): TranscriptionToolsProvider {
  return new TranscriptionToolsProvider(new TranscriptionService(new FileValidationService(mockLogger)));
}

describe('TranscriptionToolsProvider', () => {
  it('exposes checkpoint inspection without acquisition or preference mutations', async () => {
    const rows = [
      { model: 'tiny', available: true },
      { model: 'base', available: false },
    ];
    let acquisitions = 0;
    const provider = new TranscriptionToolsProvider({
      getConfiguration: async () => ({ model: 'tiny', language: 'pt' }),
      models: {
        list: async () => rows,
        start: async () => {
          acquisitions++;
        },
      },
    } as never);
    const tools = provider.build();
    expect(await tools.list_transcription_models.execute!({})).toEqual({ configuration: { model: 'tiny', language: 'pt' }, models: rows });
    expect(acquisitions).toBe(0);
    expect(tools.list_transcription_models.parametersSchema.additionalProperties).toBe(false);
    expect((tools.transcribe_audio.parametersSchema.properties!.model as any).description).toContain('user-selected');
  });
  it('expõe transcribe_audio e transcribe_video', () => {
    const provider = new TranscriptionToolsProvider({} as never);
    const tools = provider.build();

    expect(tools.transcribe_audio.name).toBe('transcribe_audio');
    expect(tools.transcribe_video.name).toBe('transcribe_video');
    expect(tools.transcribe_audio.group).toBe('ai');
    expect(tools.transcribe_video.group).toBe('ai');
  });

  it('formata saída multimodal de transcribe_video com texto e frames', () => {
    const provider = new TranscriptionToolsProvider({} as never);
    const tool = provider.build().transcribe_video;
    const output = tool.toModelOutput?.({
      toolCallId: 'call-1',
      input: {},
      output: {
        sourcePath: '/tmp/demo.webm',
        metadata: {
          durationSeconds: 10,
          width: 1280,
          height: 720,
          videoCodec: 'h264',
          audioCodec: 'aac',
          hasVideo: true,
          hasAudio: true,
          sizeBytes: 1234,
        },
        model: 'base',
        language: 'pt',
        transcript: 'exemplo',
        segments: [{ start: 0, end: 1, text: 'exemplo' }],
        frames: [{ timestampSeconds: 0, type: 'image', mimeType: 'image/jpeg', data: 'abc', fileName: 'frame-001.jpg' }],
        mode: 'audio_and_frames',
      },
    }) as { type: string; value: Array<{ type: string; text?: string; data?: string }> };

    expect(output.type).toBe('content');
    expect(output.value[0]?.type).toBe('text');
    expect(output.value[0]?.text).toContain('exemplo');
    expect(output.value[1]).toEqual({ type: 'file-data', data: 'abc', mediaType: 'image/jpeg' });
  });

  describe('end-to-end with real ffmpeg + whisper', () => {
    it('transcribe_audio.execute transcribes the real test asset', async () => {
      const tools = buildRealProvider().build();
      const output = (await tools.transcribe_audio.execute({ path: AUDIO_PATH, model: 'tiny' }, undefined)) as {
        transcript: string;
        segments: Array<{ text: string }>;
        model: string;
      };

      expect(output.model).toBe('tiny');
      expect(output.transcript.trim().length).toBeGreaterThan(0);
      expect(output.segments.length).toBeGreaterThan(0);
    }, 60_000);

    it('transcribe_video.execute transcribes the real test asset and toModelOutput renders text + frames', async () => {
      const tools = buildRealProvider().build();
      const rawOutput = await tools.transcribe_video.execute({ path: VIDEO_PATH, model: 'tiny', maxFrames: 2 }, undefined);

      const formatted = tools.transcribe_video.toModelOutput?.({ toolCallId: 'call-1', input: {}, output: rawOutput }) as {
        type: string;
        value: Array<{ type: string; text?: string; mediaType?: string }>;
      };

      expect(formatted.type).toBe('content');
      expect(formatted.value[0]?.type).toBe('text');
      expect(formatted.value[0]?.text).toContain('Transcrição');
      const frameParts = formatted.value.filter((part) => part.type === 'file-data');
      expect(frameParts.length).toBeGreaterThan(0);
      for (const frame of frameParts) {
        expect(frame.mediaType).toBe('image/jpeg');
      }
    }, 60_000);

    it('transcribe_video.execute surfaces a clear error for files without a video stream', async () => {
      const tools = buildRealProvider().build();
      await expect(tools.transcribe_video.execute({ path: AUDIO_PATH, model: 'tiny' }, undefined)).rejects.toThrow(/does not contain a video stream/);
    });
  });
});
