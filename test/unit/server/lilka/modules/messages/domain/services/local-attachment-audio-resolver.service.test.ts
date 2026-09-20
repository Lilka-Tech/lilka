import { describe, expect, it, mock } from 'bun:test';
import { LocalAttachmentResolverService } from '@/server/lilka/messages/domain/services/local-attachment-resolver.service';

const logger = { info: mock(() => undefined) } as any;
const fileContent = {
  stat: mock(async () => ({ isFile: true, size: 12 })),
  readBinary: mock(async () => ({ mimeType: 'audio/webm', base64: Buffer.from('audio').toString('base64') })),
} as any;

describe('LocalAttachmentResolverService audio policy', () => {
  it('delivers audio natively only when the model explicitly declares audio', async () => {
    const transcribeAudio = mock(async () => {
      throw new Error('should not transcribe');
    });
    const service = new LocalAttachmentResolverService(logger, fileContent, { transcribeAudio } as any);
    const [part] = await service.resolve([{ path: '/tmp/prompt.webm' }], { name: 'audio-model', inputModalities: ['text', 'audio'] } as any);

    expect(part).toEqual(expect.objectContaining({ type: 'file', delivery: 'native', mediaType: 'audio/webm' }));
    expect(transcribeAudio).not.toHaveBeenCalled();
  });

  it('transcribes audio for text-only models and ACP-compatible null models', async () => {
    const transcribeAudio = mock(async () => ({ model: 'base', transcript: 'Olá, Lilka.' }));
    const service = new LocalAttachmentResolverService(logger, fileContent, { transcribeAudio } as any);

    const [textOnly] = await service.resolve([{ path: '/tmp/prompt.webm' }], { name: 'text-model', inputModalities: ['text'] } as any);
    const [acp] = await service.resolve([{ path: '/tmp/prompt.webm' }], null);

    expect(textOnly).toEqual({ type: 'text', text: '[Transcrição de prompt.webm · Whisper base]\nOlá, Lilka.' });
    expect(acp).toEqual(textOnly);
    expect(transcribeAudio).toHaveBeenCalledTimes(2);
  });
});

it('preserves image bytes for ACP even without a model modality declaration', async () => {
  const service = new LocalAttachmentResolverService(
    logger,
    {
      stat: async () => ({ isFile: true, size: 5 }),
      readBinary: async () => ({ mimeType: 'image/png', base64: 'aW1hZ2U=' }),
    } as any,
    {} as any,
  );
  const [part] = await service.resolve([{ path: '/tmp/screenshot.png' }], null);
  expect(part).toMatchObject({ type: 'file', dataUrl: 'data:image/png;base64,aW1hZ2U=', path: '/tmp/screenshot.png' });
});
