import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FolderFileChangeEvent } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/persistent-folder-watch.contract';
import { ChokidarPersistentWatchAdapter } from '@/server/lilka/triggers/outbound/filesystem-watcher/outbound/adapters/chokidar-persistent-watch.adapter';
import { isOutsideOrIgnoredWatchPath, normalizeWatchRoot } from '@/server/lilka/triggers/outbound/filesystem-watcher/outbound/adapters/persistent-watch-scope';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate: () => boolean, description: string) {
  const deadline = performance.now() + 45_000;
  while (!predicate()) {
    if (performance.now() > deadline) throw new Error(`Timed out: ${description}`);
    await wait(10);
  }
}
async function ready(adapter: ChokidarPersistentWatchAdapter, root: string) {
  await until(() => Boolean((adapter as any).folders.get(normalizeWatchRoot(root))?.watcher?._readyEmitted), 'native chokidar readiness');
  return (adapter as any).folders.get(normalizeWatchRoot(root)).watcher;
}

describe('N01 / SC29 persistent watcher private fixtures', () => {
  test('prunes a large dependency tree before traversal, shares lexical roots, contains symlinks, rename/delete and close', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lilka-watch-N01-'));
    const outside = await mkdtemp(path.join(tmpdir(), 'lilka-watch-outside-'));
    const adapter = new ChokidarPersistentWatchAdapter(createPinoLoggerMock() as any);
    const events: FolderFileChangeEvent[] = [];
    adapter.setHandler((event) => events.push(event));
    try {
      await mkdir(path.join(root, 'src'));
      for (const ignored of ['node_modules', 'dist', 'build', '.git']) {
        await mkdir(path.join(root, ignored, 'nested'), { recursive: true });
      }
      await Promise.all(Array.from({ length: 2000 }, (_, index) => writeFile(path.join(root, 'node_modules', 'nested', `${index}.js`), 'fixture')));
      await symlink(outside, path.join(root, 'external-link'));
      adapter.acquire(root);
      adapter.acquire(`${root}/.`);
      const watcher = await ready(adapter, root);
      expect((adapter as any).folders.size).toBe(1);
      const watched = Object.keys(watcher.getWatched());
      expect(watched.some((value) => /node_modules|\/dist|\/build|\.git/.test(value))).toBe(false);
      expect(watched.some((value) => value.startsWith(outside))).toBe(false);
      await writeFile(path.join(root, 'node_modules', 'nested', 'noise.js'), 'noise');
      await writeFile(path.join(outside, 'personal-fixture.txt'), 'outside');
      await writeFile(path.join(root, 'src', 'first.ts'), 'first');
      await until(() => events.filter((event) => event.filePath.endsWith('first.ts') && event.event === 'add').length >= 2, 'one relevant add per alias');
      expect(
        events
          .filter((event) => event.filePath.endsWith('first.ts') && event.event === 'add')
          .map((event) => event.folderPath)
          .sort(),
      ).toEqual([root, `${root}/.`].sort());
      expect(events.filter((event) => event.filePath.endsWith('first.ts')).every((event) => event.event === 'add' || event.event === 'change')).toBe(true);
      // A native create may also produce a valid change; do not count it as a
      // duplicate add. Exercise a distinct post-create write independently.
      await wait(250);
      const beforeChange = events.length;
      await writeFile(path.join(root, 'src', 'first.ts'), 'first updated');
      await until(
        () => events.slice(beforeChange).filter((event) => event.filePath.endsWith('first.ts') && event.event === 'change').length >= 2,
        'one explicit change per alias',
      );
      expect(
        events
          .slice(beforeChange)
          .filter((event) => event.filePath.endsWith('first.ts') && event.event === 'change')
          .map((event) => event.folderPath)
          .sort(),
      ).toEqual([root, `${root}/.`].sort());
      expect(
        events
          .filter((event) => event.filePath.endsWith('first.ts') && event.event === 'add')
          .map((event) => event.folderPath)
          .sort(),
      ).toEqual([root, `${root}/.`].sort());
      console.info(
        'N01_NATIVE_ALIAS_EVENT_KINDS',
        JSON.stringify(
          events
            .filter((event) => event.filePath.endsWith('first.ts'))
            .slice(0, 8)
            .map(({ event, folderPath }) => ({ event, alias: folderPath === root ? 'root' : 'root-dot' })),
        ),
      );
      expect(events.some((event) => /noise|personal-fixture/.test(event.filePath))).toBe(false);
      await rename(path.join(root, 'src', 'first.ts'), path.join(root, 'src', 'renamed.ts'));
      await until(() => events.some((event) => event.filePath.endsWith('renamed.ts')), 'rename addition');
      await rm(path.join(root, 'src', 'renamed.ts'));
      await wait(300);
      const count = events.length;
      adapter.release(root);
      expect((adapter as any).folders.size).toBe(1);
      adapter.release(`${root}/.`);
      await adapter.onApplicationShutdown();
      expect((adapter as any).folders.size).toBe(0);
      expect(watcher.closed).toBe(true);
      await writeFile(path.join(root, 'src', 'after-close.ts'), 'closed');
      await wait(200);
      expect(events.length).toBe(count);
    } finally {
      await adapter.onApplicationShutdown();
      await Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]);
    }
  }, 60_000);

  test('rejects a newly added file symlink whose target is outside the watched root in private fixture data', async () => {
    const base = await realpath(await mkdtemp(path.join(tmpdir(), 'lilka-watch-symlink-')));
    const root = path.join(base, 'workspaces', 'watch-root');
    const dataDir = path.join(base, 'data');
    const target = path.join(dataDir, 'outside-root.txt');
    const adapter = new ChokidarPersistentWatchAdapter(createPinoLoggerMock() as any);
    const events: FolderFileChangeEvent[] = [];
    adapter.setHandler((event) => events.push(event));
    try {
      await mkdir(root, { recursive: true });
      await mkdir(dataDir, { recursive: true });
      await writeFile(target, 'private fixture only');
      adapter.acquire(root);
      await ready(adapter, root);
      await symlink(target, path.join(root, 'outside-file.txt'));
      await writeFile(path.join(root, 'safe.txt'), 'safe');
      await until(() => events.some((event) => event.filePath.endsWith('/safe.txt')), 'safe file after symlink');
      await wait(250);
      expect(events.some((event) => event.filePath.endsWith('/outside-file.txt'))).toBe(false);
      const swapped = path.join(root, 'swapped.txt');
      await writeFile(swapped, 'initial private file');
      await until(() => (adapter as any).folders.get(root).pending.has(swapped), 'pending real file before swap');
      await rm(swapped);
      await symlink(target, swapped);
      await wait(250);
      expect(events.some((event) => event.filePath === swapped)).toBe(false);
    } finally {
      await adapter.onApplicationShutdown();
      await rm(base, { recursive: true, force: true });
    }
  }, 60_000);

  test('canonical symlink aliases and ancestor subscriptions share the same watcher; handoff narrows after release', async () => {
    const base = await mkdtemp(path.join(tmpdir(), 'lilka-watch-shared-'));
    const root = path.join(base, 'root');
    const child = path.join(root, 'src');
    const alias = path.join(base, 'alias');
    const adapter = new ChokidarPersistentWatchAdapter(createPinoLoggerMock() as any);
    const events: FolderFileChangeEvent[] = [];
    adapter.setHandler((event) => events.push(event));
    try {
      await mkdir(child, { recursive: true });
      await symlink(root, alias);
      adapter.acquire(child);
      await ready(adapter, child);
      adapter.acquire(root);
      adapter.acquire(alias);
      await ready(adapter, root);
      const watcher = (adapter as any).folders.get(normalizeWatchRoot(root)).watcher;
      expect((adapter as any).folders.get(normalizeWatchRoot(child)).watcher).toBe(watcher);
      expect(adapter.resourceSnapshot()).toMatchObject({ roots: 2, aliases: 3, watchers: 1 });
      await writeFile(path.join(child, 'one.txt'), 'one');
      await until(() => events.filter((event) => event.filePath.endsWith('one.txt') && event.event === 'add').length >= 3, 'per-scope add');
      expect(
        events
          .filter((event) => event.filePath.endsWith('one.txt') && event.event === 'add')
          .map((event) => event.folderPath)
          .sort(),
      ).toEqual([root, child, alias].sort());
      expect(events.every((event) => event.event === 'add' || event.event === 'change')).toBe(true);
      expect(events.find((event) => event.folderPath === alias)?.filePath).toBe(path.join(alias, 'src', 'one.txt'));
      adapter.release(root);
      adapter.release(alias);
      await until(() => {
        const narrowed = (adapter as any).folders.get(normalizeWatchRoot(child))?.watcher;
        return narrowed !== watcher && Boolean(narrowed?._readyEmitted) && watcher.closed && adapter.resourceSnapshot().closing === 0;
      }, 'old broad watcher closed');
      expect(adapter.resourceSnapshot()).toMatchObject({ roots: 1, aliases: 1, watchers: 1, pendingBytes: 0 });
      await wait(50);
      await writeFile(path.join(child, 'two.txt'), 'two');
      await until(() => events.some((event) => event.filePath.endsWith('two.txt')), 'after narrowed handoff');
      expect(events.filter((event) => event.filePath.endsWith('two.txt') && event.event === 'add').map((event) => event.folderPath)).toEqual([child]);
    } finally {
      await adapter.onApplicationShutdown();
      await rm(base, { recursive: true, force: true });
    }
  }, 60_000);

  test('filters file patterns before file watch registration and expands/shrinks the shared pattern union', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lilka-watch-pattern-'));
    const adapter = new ChokidarPersistentWatchAdapter(createPinoLoggerMock() as any);
    const events: FolderFileChangeEvent[] = [];
    adapter.setHandler((event) => events.push(event));
    try {
      await writeFile(path.join(root, 'initial.ts'), 'ts');
      await writeFile(path.join(root, 'initial.md'), 'md');
      adapter.acquire(root, { filePattern: '\\.ts$' });
      const first = await ready(adapter, root);
      expect((first.getWatched()[normalizeWatchRoot(root)] ?? []).includes('initial.md')).toBe(false);
      adapter.acquire(root, { filePattern: '\\.md$' });
      await until(() => {
        const watcher = (adapter as any).folders.get(normalizeWatchRoot(root))?.watcher;
        return watcher !== first && watcher?._readyEmitted;
      }, 'expanded pattern ready');
      const expanded = (adapter as any).folders.get(normalizeWatchRoot(root))?.watcher;
      await writeFile(path.join(root, 'added.md'), 'new');
      await until(() => events.some((event) => event.filePath.endsWith('added.md')), 'expanded md');
      adapter.release(root, { filePattern: '\\.ts$' });
      await until(() => {
        const watcher = (adapter as any).folders.get(normalizeWatchRoot(root))?.watcher;
        return watcher !== expanded && watcher?._readyEmitted;
      }, 'narrowed pattern ready');
      await writeFile(path.join(root, 'hidden.ts'), 'hidden');
      await writeFile(path.join(root, 'visible.md'), 'visible');
      await until(() => events.some((event) => event.filePath.endsWith('visible.md')), 'remaining md');
      expect(events.some((event) => event.filePath.endsWith('hidden.ts'))).toBe(false);
    } finally {
      await adapter.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);

  test('explicit ignored root remains opt-in; release during lazy setup cannot resurrect handles', async () => {
    const fixture = await mkdtemp(path.join(tmpdir(), 'lilka-watch-optin-'));
    const root = path.join(fixture, 'node_modules');
    const adapter = new ChokidarPersistentWatchAdapter(createPinoLoggerMock() as any);
    const events: FolderFileChangeEvent[] = [];
    adapter.setHandler((event) => events.push(event));
    try {
      await mkdir(root);
      adapter.acquire(root);
      adapter.release(root);
      adapter.acquire(root);
      const watcher = await ready(adapter, root);
      await writeFile(path.join(root, 'explicit.js'), 'opt-in');
      await until(() => events.some((event) => event.event === 'add'), 'explicit ignored root add');
      expect(events.every((event) => event.filePath === path.join(root, 'explicit.js') && (event.event === 'add' || event.event === 'change'))).toBe(true);
      expect(events.filter((event) => event.event === 'add')).toEqual([{ folderPath: root, filePath: path.join(root, 'explicit.js'), event: 'add' }]);
      await adapter.onApplicationShutdown();
      expect(watcher.closed).toBe(true);
      adapter.acquire(root);
      expect((adapter as any).folders.size).toBe(0);
    } finally {
      await adapter.onApplicationShutdown();
      await rm(fixture, { recursive: true, force: true });
    }
  }, 60_000);

  test('coalesces duplicate paths, bounds pending state and flushes the last burst without dropping files', async () => {
    const adapter = new ChokidarPersistentWatchAdapter(createPinoLoggerMock() as any);
    const events: FolderFileChangeEvent[] = [];
    adapter.setHandler((event) => events.push(event));
    // This unit isolates bounded queue semantics; native tests above exercise actual boundary checks.
    (adapter as any).isSafeFile = () => true;
    const entry = { refs: new Map([['/fixture', 1]]), pending: new Map(), closed: false, timer: undefined };
    try {
      for (let index = 0; index < 300; index++) {
        const file = `/fixture/${index}.ts`;
        (adapter as any).queue('/fixture', entry, file, 'add');
        (adapter as any).queue('/fixture', entry, file, 'change');
        (adapter as any).queue('/fixture', entry, file, 'change');
        expect(entry.pending.size).toBeLessThanOrEqual(256);
      }
      await until(() => events.length === 600, 'final bounded burst');
      expect(new Set(events.map((event) => event.filePath)).size).toBe(300);
      expect(events.filter((event) => event.event === 'add').length).toBe(300);
      expect(events.filter((event) => event.event === 'change').length).toBe(300);
      (adapter as any).queue('/fixture', entry, '/fixture/deleted.ts', 'add');
      entry.pending.delete('/fixture/deleted.ts');
      (adapter as any).close(entry);
      await wait(150);
      expect(events.length).toBe(600);
    } finally {
      (adapter as any).close(entry);
      await adapter.onApplicationShutdown();
    }
  }, 60_000);

  test('scope rejects sibling prefixes and nested artifacts without rejecting explicit roots', () => {
    expect(isOutsideOrIgnoredWatchPath('/fixture/project', '/fixture/project-other/file')).toBe(true);
    expect(isOutsideOrIgnoredWatchPath('/fixture/project', '/fixture/project/node_modules/a')).toBe(true);
    expect(isOutsideOrIgnoredWatchPath('/fixture/node_modules', '/fixture/node_modules/a')).toBe(false);
    expect(isOutsideOrIgnoredWatchPath('/fixture/project', '/fixture/project/src/file.ts')).toBe(false);
  }, 60_000);
});
