import { describe, expect, it } from 'bun:test';
import { FILE_PATH_REGEX, MEDIA_TYPE_MAP, URL_REGEX } from '@/server/lilka/messages/domain/helpers/file-content.helper';

describe('FileContentHelper Constants', () => {
  it('URL_REGEX matches http URLs', () => {
    const matches = 'check https://example.com/path'.match(URL_REGEX);
    expect(matches).not.toBeNull();
    expect((matches as RegExpMatchArray)[0]).toBe('https://example.com/path');
  });

  it('FILE_PATH_REGEX matches file paths with extensions', () => {
    const matches = 'read ./src/file.ts here'.match(FILE_PATH_REGEX);
    expect(matches).not.toBeNull();
  });

  it('MEDIA_TYPE_MAP has common extensions', () => {
    expect(MEDIA_TYPE_MAP['.ts']).toBe('application/typescript');
    expect(MEDIA_TYPE_MAP['.json']).toBe('application/json');
    expect(MEDIA_TYPE_MAP['.png']).toBe('image/png');
  });
});
