import { expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isCurrentHistoryDocumentPath, resolveHistoryDocumentPath } from '@/server/shared/helpers/history-document-path';

test('resolves native local documents without reading contents or treating titles as paths', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'history-document-'));
  try {
    const document = join(directory, 'synthetic ação.txt');
    await writeFile(document, 'Synthetic fixture only.');
    const url = pathToFileURL(document).href;
    expect(await resolveHistoryDocumentPath(url)).toBe(await realpath(document));
    const alias = join(directory, 'alias.txt');
    await symlink(document, alias);
    expect(await resolveHistoryDocumentPath(pathToFileURL(alias).href)).toBe(await realpath(document));
    expect(await isCurrentHistoryDocumentPath(await realpath(document))).toBe(true);
    expect(await isCurrentHistoryDocumentPath(alias)).toBe(false);
    expect(await isCurrentHistoryDocumentPath(directory)).toBe(false);
    expect(await isCurrentHistoryDocumentPath('relative.txt')).toBe(false);
    expect(await isCurrentHistoryDocumentPath('/missing/history-document.txt')).toBe(false);
    for (const invalid of [
      document,
      'window title',
      'https://example.com/file',
      'file://remote/share/document',
      `${url}?query`,
      `${url}#fragment`,
      `${url}%00`,
      `${url}%0a`,
      `${url}\n`,
      pathToFileURL(directory).href,
      pathToFileURL(join(directory, 'missing')).href,
      'file:///invalid%2Fencoded',
      'x'.repeat(8193),
    ]) {
      expect(await resolveHistoryDocumentPath(invalid)).toBeNull();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
