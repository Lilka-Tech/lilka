import { extname, relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemWatchContract } from '../../domain/contracts/filesystem-watch.contract';
import type { WorkspaceChangeEvent } from '../../domain/dtos/filesystem.dto';
import { FileValidationService } from '../../domain/services/file-validation.service';

type WorkspaceSubscriber = {
  closed: boolean;
  queue: WorkspaceChangeEvent[];
  waiting: ((result: IteratorResult<WorkspaceChangeEvent>) => void) | null;
};

type WatchedWorkspace = {
  path: string;
  watcher: chokidar.FSWatcher;
  subscribers: Set<WorkspaceSubscriber>;
  version: number;
  pendingEventCount: number;
  changedPaths: Set<string>;
  debounce: ReturnType<typeof setTimeout> | null;
};

const WORKSPACE_WATCH_DEBOUNCE_MS = 120;
const IGNORED_SEGMENTS = new Set([
  '.git',
  '.cache',
  '.codex',
  '.kiro',
  '.lilka',
  '.next',
  '.playwright-mcp',
  '.tmp',
  '.turbo',
  '.vite',
  'build',
  'coverage',
  'dist',
  'logs',
  'node_modules',
  'tmp',
]);
const IGNORED_EXTENSIONS = new Set(['.db', '.db-shm', '.db-wal', '.log', '.sqlite', '.sqlite3', '.tmp']);

@Injectable()
export class ChokidarFilesystemWatchAdapter extends FilesystemWatchContract {
  private readonly watchedWorkspaces = new Map<string, WatchedWorkspace>();

  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidation: FileValidationService,
  ) {
    super();
  }

  subscribe(rootPath: string): AsyncGenerator<WorkspaceChangeEvent> {
    const validatedPath = this.fileValidation.validatePath(rootPath);
    const entry = this.acquire(validatedPath);
    const subscriber: WorkspaceSubscriber = { closed: false, queue: [], waiting: null };
    entry.subscribers.add(subscriber);
    this.logger.debug({ rootPath: validatedPath, subscribers: entry.subscribers.size }, 'Code workspace watcher subscriber attached');
    return this.createIterator(validatedPath, subscriber);
  }

  private acquire(rootPath: string): WatchedWorkspace {
    const existing = this.watchedWorkspaces.get(rootPath);
    if (existing) return existing;

    const entry: WatchedWorkspace = {
      path: rootPath,
      watcher: chokidar.watch(rootPath, {
        ignored: (path) => this.isIgnoredPath(rootPath, path),
        ignoreInitial: true,
        persistent: true,
        usePolling: false,
      }),
      subscribers: new Set(),
      version: 0,
      pendingEventCount: 0,
      changedPaths: new Set(),
      debounce: null,
    };

    entry.watcher.on('all', (_event, changedPath) => this.handleWorkspaceEvent(entry, changedPath));
    entry.watcher.on('error', (error) => this.handleWatcherError(entry, error));
    this.watchedWorkspaces.set(rootPath, entry);
    this.logger.debug({ rootPath }, 'Code workspace watcher started');
    return entry;
  }

  private isIgnoredPath(rootPath: string, path: string): boolean {
    const relativePath = relative(rootPath, path);
    if (!relativePath || relativePath.startsWith('..')) return false;
    if (relativePath.split(/[\\/]/).some((segment) => IGNORED_SEGMENTS.has(segment))) return true;
    return IGNORED_EXTENSIONS.has(extname(relativePath));
  }

  private createIterator(rootPath: string, subscriber: WorkspaceSubscriber): AsyncGenerator<WorkspaceChangeEvent> {
    const adapter = this;
    const iterator = {
      async next(): Promise<IteratorResult<WorkspaceChangeEvent>> {
        if (subscriber.closed) return { done: true, value: undefined };
        const event = subscriber.queue.shift();
        if (event) return { done: false, value: event };
        return new Promise<IteratorResult<WorkspaceChangeEvent>>((resolve) => {
          subscriber.waiting = resolve;
        });
      },
      async return(value?: WorkspaceChangeEvent): Promise<IteratorResult<WorkspaceChangeEvent>> {
        await adapter.release(rootPath, subscriber);
        return { done: true, value };
      },
      async throw(error?: unknown): Promise<IteratorResult<WorkspaceChangeEvent>> {
        await adapter.release(rootPath, subscriber);
        throw error;
      },
      [Symbol.asyncIterator]() {
        return iterator;
      },
    };
    return iterator as AsyncGenerator<WorkspaceChangeEvent>;
  }

  private handleWorkspaceEvent(entry: WatchedWorkspace, changedPath: string): void {
    entry.pendingEventCount += 1;
    entry.changedPaths.add(changedPath);
    if (entry.debounce) return;
    entry.debounce = setTimeout(() => {
      entry.debounce = null;
      this.publish(entry);
    }, WORKSPACE_WATCH_DEBOUNCE_MS);
  }

  private publish(entry: WatchedWorkspace): void {
    const eventCount = entry.pendingEventCount;
    const changedPaths = [...entry.changedPaths];
    entry.pendingEventCount = 0;
    entry.changedPaths.clear();
    if (eventCount === 0 || entry.subscribers.size === 0) return;

    entry.version += 1;
    const event: WorkspaceChangeEvent = {
      path: entry.path,
      version: entry.version,
      eventCount,
      changedAt: new Date().toISOString(),
      changedPaths,
    };

    for (const subscriber of entry.subscribers) {
      this.enqueue(subscriber, event);
    }
  }

  private enqueue(subscriber: WorkspaceSubscriber, event: WorkspaceChangeEvent): void {
    if (subscriber.closed) return;
    const waiting = subscriber.waiting;
    if (waiting) {
      subscriber.waiting = null;
      waiting({ done: false, value: event });
      return;
    }
    subscriber.queue.push(event);
  }

  private handleWatcherError(entry: WatchedWorkspace, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error({ rootPath: entry.path, error: message }, 'Code workspace watcher failed');
    this.enqueueAll(entry, {
      path: entry.path,
      version: entry.version,
      eventCount: Math.max(entry.pendingEventCount, 1),
      changedAt: new Date().toISOString(),
      changedPaths: [...entry.changedPaths],
    });
  }

  private enqueueAll(entry: WatchedWorkspace, event: WorkspaceChangeEvent): void {
    for (const subscriber of entry.subscribers) {
      this.enqueue(subscriber, event);
    }
  }

  private async release(rootPath: string, subscriber: WorkspaceSubscriber): Promise<void> {
    if (subscriber.closed) return;
    subscriber.closed = true;
    if (subscriber.waiting) {
      subscriber.waiting({ done: true, value: undefined });
      subscriber.waiting = null;
    }
    subscriber.queue = [];

    const entry = this.watchedWorkspaces.get(rootPath);
    if (!entry) return;
    entry.subscribers.delete(subscriber);
    this.logger.debug({ rootPath, subscribers: entry.subscribers.size }, 'Code workspace watcher subscriber detached');
    if (entry.subscribers.size > 0) return;

    if (entry.debounce) {
      clearTimeout(entry.debounce);
      entry.debounce = null;
    }
    this.watchedWorkspaces.delete(rootPath);
    await entry.watcher.close();
    this.logger.debug({ rootPath }, 'Code workspace watcher stopped');
  }
}
