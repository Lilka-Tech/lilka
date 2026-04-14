import { describe, expect, it } from 'bun:test';
import { MediaTypeHelper } from '@/server/lilka/messages/domain/types/media-type-to-modality';

describe('mediaTypeToModality', () => {
  it('returns image for image/* types', () => {
    expect(MediaTypeHelper.mediaTypeToModality('image/png')).toBe('image');
    expect(MediaTypeHelper.mediaTypeToModality('image/jpeg')).toBe('image');
    expect(MediaTypeHelper.mediaTypeToModality('image/webp')).toBe('image');
    expect(MediaTypeHelper.mediaTypeToModality('image/svg+xml')).toBe('image');
  });

  it('returns audio for audio/* types', () => {
    expect(MediaTypeHelper.mediaTypeToModality('audio/mpeg')).toBe('audio');
    expect(MediaTypeHelper.mediaTypeToModality('audio/wav')).toBe('audio');
  });

  it('returns video for video/* types', () => {
    expect(MediaTypeHelper.mediaTypeToModality('video/mp4')).toBe('video');
    expect(MediaTypeHelper.mediaTypeToModality('video/webm')).toBe('video');
  });

  it('returns null for text and application types', () => {
    expect(MediaTypeHelper.mediaTypeToModality('text/plain')).toBeNull();
    expect(MediaTypeHelper.mediaTypeToModality('text/markdown')).toBeNull();
    expect(MediaTypeHelper.mediaTypeToModality('application/json')).toBeNull();
    expect(MediaTypeHelper.mediaTypeToModality('application/pdf')).toBeNull();
    expect(MediaTypeHelper.mediaTypeToModality('application/octet-stream')).toBeNull();
  });
});
