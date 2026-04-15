import { describe, expect, it } from 'bun:test';
import { MediaTypeHelper } from '@/server/lilka/messages/domain/helpers/media-type.helper';

describe('MediaTypeHelper.toModality', () => {
  it('returns image for image/* types', () => {
    expect(MediaTypeHelper.toModality('image/png')).toBe('image');
    expect(MediaTypeHelper.toModality('image/jpeg')).toBe('image');
    expect(MediaTypeHelper.toModality('image/webp')).toBe('image');
    expect(MediaTypeHelper.toModality('image/svg+xml')).toBe('image');
  });

  it('returns audio for audio/* types', () => {
    expect(MediaTypeHelper.toModality('audio/mpeg')).toBe('audio');
    expect(MediaTypeHelper.toModality('audio/wav')).toBe('audio');
  });

  it('returns video for video/* types', () => {
    expect(MediaTypeHelper.toModality('video/mp4')).toBe('video');
    expect(MediaTypeHelper.toModality('video/webm')).toBe('video');
  });

  it('returns null for text and application types', () => {
    expect(MediaTypeHelper.toModality('text/plain')).toBeNull();
    expect(MediaTypeHelper.toModality('text/markdown')).toBeNull();
    expect(MediaTypeHelper.toModality('application/json')).toBeNull();
    expect(MediaTypeHelper.toModality('application/pdf')).toBeNull();
    expect(MediaTypeHelper.toModality('application/octet-stream')).toBeNull();
  });
});
