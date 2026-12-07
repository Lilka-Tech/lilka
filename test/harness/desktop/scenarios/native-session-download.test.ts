import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { assertNativeSessionDownload, nativeDownloadFixtureDirectory, verifyNativeSessionDownload } from './native-session-download.mjs';

const valid = () => [
  { stage: 'held', mode: 'complete', downloads: 1 },
  {
    stage: 'result',
    mode: 'complete',
    state: 'completed',
    downloads: 0,
    bytes: 65536,
    sha256: createHash('sha256')
      .update(Buffer.concat([Buffer.alloc(1024, 65), Buffer.alloc(65536 - 1024, 66)]))
      .digest('hex'),
  },
  { stage: 'held', mode: 'cancel', downloads: 1 },
  { stage: 'result', mode: 'cancel', state: 'cancelled', downloads: 0 },
  { stage: 'passed', registryReleased: true },
];
test('native download oracle requires actual bytes/digest and protection complete/cancel transitions', () => {
  expect(assertNativeSessionDownload(valid()).completed).toBe(true);
  for (const change of [
    (rows: any) => rows[1].bytes--,
    (rows: any) => (rows[1].sha256 = 'a'.repeat(64)),
    (rows: any) => (rows[1].downloads = 1),
    (rows: any) => (rows[3].state = 'completed'),
    (rows: any) => (rows[4].registryReleased = false),
    (rows: any) => rows.push({ stage: 'passed' }),
  ]) {
    const rows = valid();
    change(rows);
    expect(() => assertNativeSessionDownload(rows)).toThrow('ORACLE_FAILED');
  }
});
test('missing owned launcher rejects before any Electron/file work', async () => {
  await expect(verifyNativeSessionDownload({}, () => {}, {})).rejects.toThrow('OWNED_SPAWN_REQUIRED');
});

test('fixture directory uses environment root without nonexistent paths.fixtures', () => {
  const environment = {
    root: '/private/tmp/owned-fixture',
    paths: { home: '/private/tmp/owned-fixture/home', data: '/private/tmp/owned-fixture/data', artifacts: '/private/tmp/owned-fixture/artifacts' },
  };
  expect(nativeDownloadFixtureDirectory(environment)).toBe('/private/tmp/owned-fixture/fixtures/native-session-download');
  expect(() => nativeDownloadFixtureDirectory({ paths: {} })).toThrow('PRIVATE_ROOT_REQUIRED');
});

test('Electron fixture boot is fire-and-forget, with ready awaited only inside main', async () => {
  const { readFile } = await import('node:fs/promises');
  const { parse } = await import('@babel/parser');
  const source = await readFile(new URL('../fixtures/native-session-download/entry.mjs', import.meta.url), 'utf8');
  const ast = parse(source, { sourceType: 'module' });
  const topLevelAwait: any[] = [];
  const visit = (node: any, functionDepth = 0) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'AwaitExpression' && functionDepth === 0) topLevelAwait.push(node);
    const next = functionDepth + (/Function/.test(node.type ?? '') ? 1 : 0);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc' || key === 'start' || key === 'end') continue;
      if (Array.isArray(value)) for (const child of value) visit(child, next);
      else if (value && typeof value === 'object') visit(value, next);
    }
  };
  visit(ast);
  expect(topLevelAwait).toHaveLength(0);
  expect(source).toContain('void main()');
  expect(source).toContain("phase:'ready'");
});

test('guest close waits actual asynchronous destroyed event and rejects missing destruction', async () => {
  const { EventEmitter } = await import('node:events');
  const { closeGuestAndWait } = await import('../fixtures/native-session-download/close-guest.mjs');
  const guest: any = new EventEmitter();
  let closed = false;
  guest.isDestroyed = () => false;
  guest.close = () => {
    closed = true;
    expect(guest.listenerCount('destroyed')).toBe(1);
  };
  let settled = false;
  const pending = closeGuestAndWait(guest, { timeoutMs: 1000 }).then(() => {
    settled = true;
  });
  await Promise.resolve();
  expect(closed).toBe(true);
  expect(settled).toBe(false);
  guest.emit('destroyed');
  await pending;
  expect(settled).toBe(true);
  expect(guest.listenerCount('destroyed')).toBe(0);
  await expect(closeGuestAndWait(guest, { timeoutMs: 5 })).rejects.toThrow('DESTROY_NOT_CONFIRMED');
  expect(guest.listenerCount('destroyed')).toBe(0);
});
