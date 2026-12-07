import { expect, test } from 'bun:test';
import { appendFile, mkdir, mkdtemp, truncate, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createStorageErrorObserver } from './storage-error-observer.mjs';

const id = '11111111-1111-4111-8111-111111111111';
async function fixture() {
  if (!process.env.LILKA_DATA_DIR || !process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'log-observer-'));
  const data = path.join(root, 'data'),
    artifacts = path.join(root, 'artifacts');
  await mkdir(path.join(data, 'logs'), { recursive: true });
  await mkdir(artifacts);
  const file = path.join(data, 'logs', 'lilka-server.log');
  await writeFile(file, JSON.stringify({ conversationId: id, error: 'SQLITE_FULL BEFORE MARK' }) + '\n');
  return { file, observer: createStorageErrorObserver({ environment: { paths: { data, artifacts } }, timeoutMs: 70, pollMs: 2 }) };
}
test('only a correlated post-mark application log record proves FULL; enum13 is not invented observed errno', async () => {
  const f = await fixture(),
    after = await f.observer.mark();
  await appendFile(f.file, JSON.stringify({ conversationId: '22222222-2222-4222-8222-222222222222', error: 'SQLITE_FULL unrelated' }) + '\n');
  await appendFile(f.file, JSON.stringify({ conversationId: id, error: 'SQLITE_FULL: database or disk is full', unicode: 'á😀' }) + '\n');
  const result = await f.observer.waitForStorageFull({ conversationId: id, after });
  expect(result.code).toBe('SQLITE_FULL');
  expect(result.correlatedIdentities).toEqual([id]);
  expect(result.sqliteEnumValueIsObservedErrno).toBe(false);
  expect(result.lineDigestSha256).toHaveLength(64);
});
test('ENOSPC or unrelated FULL is not accepted, nor a record before mark', async () => {
  const f = await fixture(),
    after = await f.observer.mark();
  await appendFile(f.file, JSON.stringify({ conversationId: id, error: 'ENOSPC' }) + '\n');
  await appendFile(f.file, JSON.stringify({ conversationId: '22222222-2222-4222-8222-222222222222', error: 'SQLITE_FULL' }) + '\n');
  await expect(f.observer.waitForStorageFull({ conversationId: id, after })).rejects.toThrow('NOT_OBSERVED');
});
test('truncation, invalid identity and abort fail closed', async () => {
  const f = await fixture(),
    after = await f.observer.mark();
  await truncate(f.file, 0);
  await expect(f.observer.waitForStorageFull({ conversationId: id, after })).rejects.toThrow('ROTATED');
  await expect(f.observer.waitForStorageFull({ conversationId: 'bad', after })).rejects.toThrow('SCOPE');
  const abort = new AbortController();
  abort.abort(Error('observer-cancel'));
  await expect(f.observer.waitForStorageFull({ conversationId: id, after, signal: abort.signal })).rejects.toThrow('observer-cancel');
});
