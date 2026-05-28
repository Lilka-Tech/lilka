import { describe, expect, it } from 'bun:test';
import { FileContentHelper } from '@/server/shared/helpers/file-content.helper';

describe('FileContentHelper.toModality', () => {
  it('returns image for image/* types', () => {
    expect(FileContentHelper.toModality('image/png')).toBe('image');
    expect(FileContentHelper.toModality('image/jpeg')).toBe('image');
    expect(FileContentHelper.toModality('image/webp')).toBe('image');
    expect(FileContentHelper.toModality('image/svg+xml')).toBe('image');
  });

  it('returns audio for audio/* types', () => {
    expect(FileContentHelper.toModality('audio/mpeg')).toBe('audio');
    expect(FileContentHelper.toModality('audio/wav')).toBe('audio');
  });

  it('returns video for video/* types', () => {
    expect(FileContentHelper.toModality('video/mp4')).toBe('video');
    expect(FileContentHelper.toModality('video/webm')).toBe('video');
  });

  it('returns text and application modalities', () => {
    expect(FileContentHelper.toModality('text/plain')).toBe('text');
    expect(FileContentHelper.toModality('text/markdown')).toBe('text');
    expect(FileContentHelper.toModality('application/json')).toBe('application');
    expect(FileContentHelper.toModality('application/pdf')).toBe('application');
    expect(FileContentHelper.toModality('application/octet-stream')).toBe('application');
  });

  it('throws for unsupported MIME families', () => {
    expect(() => FileContentHelper.toModality('model/gltf+json')).toThrow('Unsupported MIME type');
  });
});
