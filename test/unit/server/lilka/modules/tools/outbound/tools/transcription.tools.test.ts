import { describe, expect, it } from 'bun:test';
import { TranscriptionToolsProvider } from '@/server/lilka/tools/outbound/tools/system/ai/transcription.tools';

describe('TranscriptionToolsProvider', () => {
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
});
