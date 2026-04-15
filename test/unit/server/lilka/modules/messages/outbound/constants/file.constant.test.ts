import { describe, expect, it } from 'bun:test';
import { FileContentHelper } from '@/server/lilka/messages/domain/helpers/file-content.helper';

describe('FileContentHelper Constants', () => {
  it('URL_REGEX matches http URLs', () => {
    const matches = 'check https://example.com/path'.match(FileContentHelper.URL_REGEX);
    expect(matches).not.toBeNull();
    expect((matches as any)[0]).toBe('https://example.com/path');
  });

  it('FILE_PATH_REGEX matches file paths with extensions', () => {
    const matches = 'read ./src/file.ts here'.match(FileContentHelper.FILE_PATH_REGEX);
    expect(matches).not.toBeNull();
  });

  it('MEDIA_TYPE_MAP has common extensions', () => {
    expect(FileContentHelper.MEDIA_TYPE_MAP['.ts']).toBe('application/typescript');
    expect(FileContentHelper.MEDIA_TYPE_MAP['.json']).toBe('application/json');
    expect(FileContentHelper.MEDIA_TYPE_MAP['.png']).toBe('image/png');
  });
});
