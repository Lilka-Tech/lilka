import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { FSWatcher } from 'chokidar';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { type FolderFileChangeEvent, PersistentFolderWatchContract } from '../../../../domain/filesystem-watcher/contracts/persistent-folder-watch.contract';
import { compileWatchFilePattern } from '../../../../domain/filesystem-watcher/policies/watch-file-pattern.policy';
import { isOutsideOrIgnoredWatchPath, normalizeWatchRoot } from './persistent-watch-scope';

interface FolderEntry {
  watcher?: FSWatcher;
  refs: Map<string, number>;
  pending: Map<string, Set<'add' | 'change'>>;
  timer?: ReturnType<typeof setTimeout>;
  closed: boolean;
}
const loadChokidar = lazyModule(() => import('chokidar'));
const COALESCE_MS = 100;
const MAX_PENDING_FILES = 256;
const MAX_PENDING_BYTES = 1024 * 1024;

/** One shared chokidar instance deduplicates overlapping directory handles before traversal. */
@Injectable()
export class ChokidarPersistentWatchAdapter implements PersistentFolderWatchContract, OnApplicationShutdown {
  private readonly folders = new Map<string, FolderEntry>();
  private readonly filters = new Map<string, Map<string, { pattern?: RegExp; refs: number }>>();
  private readonly aliases = new Map<string, string>();
  private readonly closing = new Set<Promise<void>>();
  private current?: FSWatcher;
  private candidate?: FSWatcher;
  private rebuildTimer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private pendingBytes = 0;
  private stopped = false;
  private handler?: (event: FolderFileChangeEvent) => void;
  constructor(@InjectPinoLogger(ChokidarPersistentWatchAdapter.name) private readonly logger: PinoLogger) {}
  setHandler(handler: (event: FolderFileChangeEvent) => void) {
    this.handler = handler;
  }
  acquire(folderPath: string, options?: { filePattern?: string }): void {
    if (this.stopped) return;
    if (Buffer.byteLength(folderPath) > 4096) throw new Error('WATCH_ROOT_PATH_TOO_LARGE');
    if (!this.aliases.has(folderPath) && this.aliases.size >= 128) throw new Error('WATCH_ALIAS_CAPACITY');
    const root = this.aliases.get(folderPath) ?? normalizeWatchRoot(folderPath);
    const existing = this.folders.get(root);
    if (!existing && this.folders.size >= 64) throw new Error('WATCH_ROOT_CAPACITY');
    const patternKey = options?.filePattern ?? '';
    const filters = this.filters.get(folderPath) ?? new Map<string, { pattern?: RegExp; refs: number }>();
    const filter = filters.get(patternKey);
    if (!filter && [...this.filters.values()].reduce((sum, values) => sum + values.size, 0) >= 1024) throw new Error('WATCH_PATTERN_CAPACITY');
    const pattern = filter?.pattern ?? (patternKey ? compileWatchFilePattern(patternKey) : undefined);
    filters.set(patternKey, { pattern, refs: (filter?.refs ?? 0) + 1 });
    this.filters.set(folderPath, filters);
    if (existing) {
      existing.refs.set(folderPath, (existing.refs.get(folderPath) ?? 0) + 1);
      this.aliases.set(folderPath, root);
      if (!filter) this.scheduleRebuild();
      return;
    }
    this.aliases.set(folderPath, root);
    this.folders.set(root, { refs: new Map([[folderPath, 1]]), pending: new Map(), closed: false });
    this.scheduleRebuild();
  }
  release(folderPath: string, options?: { filePattern?: string }): void {
    const root = this.aliases.get(folderPath);
    if (!root) return;
    const entry = this.folders.get(root);
    const refs = entry?.refs.get(folderPath);
    if (!entry || !refs) return;
    const filters = this.filters.get(folderPath);
    const key = options?.filePattern ?? '';
    const filter = filters?.get(key);
    if (!filter) return;
    const changed = filter.refs === 1;
    if (filter.refs > 1) filter.refs--;
    else filters?.delete(key);
    if (!filters?.size) this.filters.delete(folderPath);
    if (refs > 1) {
      entry.refs.set(folderPath, refs - 1);
      if (changed) this.scheduleRebuild();
      return;
    }
    entry.refs.delete(folderPath);
    this.aliases.delete(folderPath);
    if (entry.refs.size) {
      if (changed) this.scheduleRebuild();
      return;
    }
    this.folders.delete(root);
    this.close(entry);
    this.scheduleRebuild();
  }
  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.rebuildTimer);
    this.revision++;
    for (const entry of this.folders.values()) this.close(entry);
    this.folders.clear();
    this.aliases.clear();
    this.filters.clear();
    this.closeWatcher(this.current);
    this.closeWatcher(this.candidate);
    this.current = undefined;
    this.candidate = undefined;
    await Promise.all([...this.closing]);
  }
  resourceSnapshot() {
    return {
      roots: this.folders.size,
      aliases: this.aliases.size,
      pendingBytes: this.pendingBytes,
      watchers: Number(Boolean(this.current)) + Number(Boolean(this.candidate && this.candidate !== this.current)),
      closing: this.closing.size,
    };
  }
  private scheduleRebuild() {
    this.revision++;
    clearTimeout(this.rebuildTimer);
    if (!this.folders.size) {
      this.closeWatcher(this.current);
      this.closeWatcher(this.candidate);
      this.current = undefined;
      this.candidate = undefined;
      return;
    }
    this.rebuildTimer = setTimeout(() => {
      this.rebuildTimer = undefined;
      void this.rebuild().catch((error) => this.logger.error({ error }, 'Persistent watch rebuild failed'));
    }, COALESCE_MS);
  }
  private async rebuild() {
    const chokidar = await loadChokidar();
    if (this.stopped || !this.folders.size) return;
    const revision = this.revision;
    this.closeWatcher(this.candidate);
    const watcher = chokidar.watch([...this.folders.keys()], {
      // Chokidar deduplicates its own overlapping roots; explicit ignored roots remain opt-in.
      ignored: (candidate, stats) =>
        Boolean(stats?.isSymbolicLink()) || !this.acceptsTraversal(candidate) || (Boolean(stats?.isFile()) && !this.acceptsFile(candidate)),
      followSymlinks: false,
      persistent: true,
      ignoreInitial: true,
    });
    this.candidate = watcher;
    for (const entry of this.folders.values()) entry.watcher = watcher;
    const emit = (filePath: string, event: 'add' | 'change') => {
      if (this.stopped) return;
      for (const [root, entry] of this.folders) if (!isOutsideOrIgnoredWatchPath(root, filePath)) this.queue(root, entry, filePath, event);
    };
    watcher.on('add', (file) => emit(file, 'add'));
    watcher.on('change', (file) => emit(file, 'change'));
    watcher.on('unlink', (file) => {
      for (const entry of this.folders.values()) if (entry.pending.delete(file)) this.pendingBytes -= this.pathBytes(file);
    });
    watcher.on('error', (error) => this.logger.error({ error }, 'Persistent shared folder watch failed'));
    watcher.once('ready', () => {
      if (this.stopped || this.candidate !== watcher || revision !== this.revision) return;
      const old = this.current;
      this.current = watcher;
      this.candidate = undefined;
      this.closeWatcher(old);
    });
  }
  private acceptsTraversal(candidate: string): boolean {
    for (const root of this.folders.keys()) {
      if (!isOutsideOrIgnoredWatchPath(root, candidate)) return true;
      // Allow ancestors only to reach an explicitly requested nested root, never their unrelated descendants.
      const toRoot = relative(resolve(candidate), root);
      if (toRoot && toRoot !== '..' && !toRoot.startsWith('../') && !toRoot.startsWith('..\\') && !isAbsolute(toRoot)) return true;
    }
    return false;
  }
  private acceptsFile(file: string, alias?: string, root?: string): boolean {
    if (alias && root) {
      const filters = this.filters.get(alias);
      if (!filters) return true;
      const reported = resolve(alias, relative(root, file));
      return [...filters.values()].some((filter) => !filter.pattern || filter.pattern.test(reported));
    }
    for (const [canonical, entry] of this.folders)
      if (!isOutsideOrIgnoredWatchPath(canonical, file)) for (const folder of entry.refs.keys()) if (this.acceptsFile(file, folder, canonical)) return true;
    return false;
  }
  private pathBytes(file: string) {
    return Buffer.byteLength(file) * 2 + 128;
  }
  private queue(root: string, entry: FolderEntry, filePath: string, event: 'add' | 'change') {
    if (entry.closed || isOutsideOrIgnoredWatchPath(root, filePath)) return;
    if (!entry.pending.has(filePath) && (entry.pending.size >= MAX_PENDING_FILES || this.pendingBytes + this.pathBytes(filePath) > MAX_PENDING_BYTES)) {
      for (const [key, value] of this.folders) this.flush(key, value);
      if (entry.pending.size) this.flush(root, entry);
    }
    if (!entry.pending.has(filePath)) this.pendingBytes += this.pathBytes(filePath);
    const types = entry.pending.get(filePath) ?? new Set<'add' | 'change'>();
    types.add(event);
    entry.pending.set(filePath, types);
    if (!entry.timer) entry.timer = setTimeout(() => this.flush(root, entry), COALESCE_MS);
  }
  private flush(root: string, entry: FolderEntry) {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    const batch = [...entry.pending];
    entry.pending.clear();
    for (const [file] of batch) this.pendingBytes -= this.pathBytes(file);
    if (entry.closed) return;
    for (const [filePath, types] of batch) {
      if (!this.isSafeFile(root, filePath)) continue;
      for (const event of types)
        for (const folderPath of entry.refs.keys())
          if (this.acceptsFile(filePath, folderPath, root)) this.handler?.({ folderPath, filePath: resolve(folderPath, relative(root, filePath)), event });
    }
  }
  private isSafeFile(root: string, filePath: string) {
    try {
      return lstatSync(filePath).isFile() && !isOutsideOrIgnoredWatchPath(realpathSync(root), realpathSync(filePath));
    } catch {
      return false;
    }
  }
  private close(entry: FolderEntry) {
    entry.closed = true;
    clearTimeout(entry.timer);
    for (const file of entry.pending.keys()) this.pendingBytes -= this.pathBytes(file);
    entry.pending.clear();
  }
  private closeWatcher(watcher?: FSWatcher) {
    if (!watcher) return;
    const close = watcher.close();
    this.closing.add(close);
    void close.catch((error) => this.logger.error({ error }, 'Persistent watch close failed')).finally(() => this.closing.delete(close));
  }
}
