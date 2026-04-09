import { describe, expect, it } from 'bun:test';
import { mediaTypeToModality } from '@/server/modules/lilka/messages/domain/helpers/media-type-to-modality';

describe('mediaTypeToModality', () => {
  it('returns image for image/* types', () => {
    expect(mediaTypeToModality('image/png')).toBe('image');
    expect(mediaTypeToModality('image/jpeg')).toBe('image');
    expect(mediaTypeToModality('image/webp')).toBe('image');
    expect(mediaTypeToModality('image/svg+xml')).toBe('image');
  });

  it('returns audio for audio/* types', () => {
    expect(mediaTypeToModality('audio/mpeg')).toBe('audio');
    expect(mediaTypeToModality('audio/wav')).toBe('audio');
  });

  it('returns video for video/* types', () => {
    expect(mediaTypeToModality('video/mp4')).toBe('video');
    expect(mediaTypeToModality('video/webm')).toBe('video');
  });

  it('returns null for text and application types', () => {
    expect(mediaTypeToModality('text/plain')).toBeNull();
    expect(mediaTypeToModality('text/markdown')).toBeNull();
    expect(mediaTypeToModality('application/json')).toBeNull();
    expect(mediaTypeToModality('application/pdf')).toBeNull();
    expect(mediaTypeToModality('application/octet-stream')).toBeNull();
  });
});
