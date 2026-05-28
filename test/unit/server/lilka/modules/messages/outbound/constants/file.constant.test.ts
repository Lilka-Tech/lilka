import { describe, expect, it } from 'bun:test';
import { FileContentHelper } from '@/server/shared/helpers/file-content.helper';
import { MimeHelper } from '@/server/shared/helpers/mime.helper';

describe('FileContentHelper Constants', () => {
  it('URL_REGEX matches http URLs', () => {
    const matches = 'check https://example.com/path'.match(FileContentHelper.urlRegex);
    expect(matches).not.toBeNull();
    expect((matches as RegExpMatchArray)[0]).toBe('https://example.com/path');
  });

  it('FILE_PATH_REGEX matches file paths with extensions', () => {
    const matches = 'read ./src/file.ts here'.match(FileContentHelper.filePathRegex);
    expect(matches).not.toBeNull();
  });

  it('MEDIA_TYPE_MAP has common extensions', () => {
    expect(MimeHelper.mimeTypeMap['.ts']).toBe('application/typescript');
    expect(MimeHelper.mimeTypeMap['.json']).toBe('application/json');
    expect(MimeHelper.mimeTypeMap['.png']).toBe('image/png');
  });
});
