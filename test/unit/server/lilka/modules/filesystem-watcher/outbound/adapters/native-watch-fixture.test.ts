import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NodeFsSyncWatchAdapter } from '@/server/lilka/triggers/outbound/filesystem-watcher/outbound/adapters/node-fs-sync-watch.adapter';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function nextRelevant(iterator: AsyncGenerator<string[]>, predicate: (paths: string[]) => boolean) {
  while (true) {
    const next = await iterator.next();
    if (next.done) throw new Error('native fixture stream ended before expected event');
    if (predicate(next.value)) return next.value;
  }
}

describe('N01/SC29 real native private filesystem', () => {
  test('canonical aliases/ancestor scopes share one OS stream, release narrows it, rename/delete survive and outside symlinks stay silent', async () => {
    const base = await mkdtemp(path.join(tmpdir(), 'lilka-native-SC29-'));
    const root = path.join(base, 'root');
    const child = path.join(root, 'src');
    const outside = path.join(base, 'outside');
    const alias = path.join(base, 'alias');
    const adapter = new NodeFsSyncWatchAdapter();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 8000);
    let parent: AsyncGenerator<string[]> | undefined;
    let nested: AsyncGenerator<string[]> | undefined;
    try {
      await mkdir(child, { recursive: true });
      await mkdir(outside);
      await symlink(root, alias);
      nested = adapter.subscribe(path.join(alias, 'src'), abort.signal, { recursive: true });
      const nestedFirst = nested.next();
      await pause(30);
      parent = adapter.subscribe(root, abort.signal, { recursive: true });
      const parentFirst = parent.next();
      await pause(30);
      expect(adapter.resourceSnapshot().nativeStreams).toBe(1);
      await writeFile(path.join(child, 'one.txt'), 'fixture');
      await nestedFirst;
      await parentFirst;
      // Releasing ancestor installs the narrower child stream before closing the broad one.
      await parent.return(undefined);
      await pause(20);
      expect(adapter.resourceSnapshot().nativeStreams).toBe(1);
      expect((await nested.next()).value).toEqual([]);
      // Allow macOS FSEvents to finish attaching the narrowed replacement stream before mutating.
      await pause(250);
      const renameEvent = nextRelevant(nested, (paths) => paths.some((file) => file.endsWith('renamed.txt')));
      await rename(path.join(child, 'one.txt'), path.join(child, 'renamed.txt'));
      await renameEvent;
      const deleteEvent = nextRelevant(nested, (paths) => paths.some((file) => file.endsWith('renamed.txt')));
      await rm(path.join(child, 'renamed.txt'));
      await deleteEvent;
      await writeFile(path.join(outside, 'secret.txt'), 'private fixture');
      const safe = nextRelevant(nested, (paths) => paths.some((file) => file.endsWith('safe.txt')));
      await symlink(path.join(outside, 'secret.txt'), path.join(child, 'link.txt'));
      await writeFile(path.join(child, 'safe.txt'), 'safe');
      const paths = await safe;
      expect(paths.some((file) => file.endsWith('link.txt'))).toBe(false);
      abort.abort();
      await nested.return(undefined);
      expect(adapter.resourceSnapshot()).toMatchObject({ nativeStreams: 0, subscriptions: 0, pendingBytes: 0 });
    } finally {
      clearTimeout(timer);
      abort.abort();
      await parent?.return(undefined);
      await nested?.return(undefined);
      adapter.onApplicationShutdown();
      await rm(base, { recursive: true, force: true });
    }
  }, 12000);

  test('5k ignored dependency entries cause no application traversal or downstream events in native streaming', async () => {
    const base = await mkdtemp(path.join(tmpdir(), 'lilka-native-100k-'));
    const dependency = path.join(base, 'node_modules');
    const adapter = new NodeFsSyncWatchAdapter();
    const abort = new AbortController();
    let iterator: AsyncGenerator<string[]> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await mkdir(dependency);
      // Empty files keep fixture payload bounded; create in small batches to avoid descriptor pressure.
      for (let start = 0; start < 5000; start += 256)
        await Promise.all(Array.from({ length: Math.min(256, 5000 - start) }, (_, offset) => writeFile(path.join(dependency, `${start + offset}.js`), '')));
      iterator = adapter.subscribe(base, abort.signal, { recursive: true });
      const next = iterator.next();
      // Allow macOS FSEvents to finish attaching after the 5k fixture creation burst.
      await pause(500);
      expect(adapter.resourceSnapshot().nativeStreams).toBe(1);
      await writeFile(path.join(dependency, 'noise.js'), 'ignored');
      await writeFile(path.join(base, 'visible.txt'), 'visible');
      timer = setTimeout(() => abort.abort(), 12000);
      const event = await next;
      expect(event.done).toBe(false);
      expect(event.value).toEqual([path.join(await realpath(base), 'visible.txt')]);
      expect(adapter.resourceSnapshot().pendingBytes).toBe(0);
      abort.abort();
      await iterator.return(undefined);
      expect(adapter.resourceSnapshot().nativeStreams).toBe(0);
    } finally {
      if (timer) clearTimeout(timer);
      abort.abort();
      await iterator?.return(undefined);
      adapter.onApplicationShutdown();
      await rm(base, { recursive: true, force: true });
    }
  }, 60000);
});
