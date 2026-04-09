import { describe, expect, it } from 'bun:test';
import { validateInputModalities } from '@/server/modules/lilka/messages/domain/services/message.service';
import type { ParsedUserPrompt } from '@/server/modules/lilka/messages/outbound/types/ai-settings.type';

describe('validateInputModalities', () => {
  it('passes when model supports the attachment modality', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'text', text: 'describe this image' },
      { type: 'file', mediaType: 'image/png', url: '/path/to/image.png' },
    ];
    const model = { inputModalities: ['text', 'image'] } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });

  it('throws when model does not support image input', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'text', text: 'describe this' },
      { type: 'file', mediaType: 'image/png', url: '/path/to/image.png' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).toThrow(/image/);
  });

  it('throws when model does not support audio input', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'audio/mpeg', url: '/path/to/audio.mp3' },
    ];
    const model = { inputModalities: ['text', 'image'] } as any;

    expect(() => validateInputModalities(parts, model)).toThrow(/audio/);
  });

  it('throws when model does not support video input', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'video/mp4', url: '/path/to/video.mp4' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).toThrow(/video/);
  });

  it('does not throw for text/document attachments regardless of model capabilities', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'application/pdf', url: '/path/to/doc.pdf' },
      { type: 'file', mediaType: 'text/plain', url: '/path/to/file.txt' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });

  it('does not throw when model has no inputModalities (null)', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'image/png', url: '/path/to/image.png' },
    ];
    const model = { inputModalities: undefined } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });

  it('does not throw for text-only prompts', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'text', text: 'hello world' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });
});
