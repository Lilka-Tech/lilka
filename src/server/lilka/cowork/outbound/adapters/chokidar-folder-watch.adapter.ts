import { Injectable } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { PinoLogger } from 'nestjs-pino';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { FolderWatchContract } from '../../domain/contracts/folder-watch.contract';
import type { FolderChangeEvent } from '../../domain/dtos/cowork.dto';

type FolderWatchSubscriber = {
  closed: boolean;
  queue: FolderChangeEvent[];
  waiting: ((result: IteratorResult<FolderChangeEvent>) => void) | null;
};

type WatchedFolder = {
  path: string;
  watcher: chokidar.FSWatcher;
  subscribers: Set<FolderWatchSubscriber>;
  version: number;
  pendingEventCount: number;
  debounce: ReturnType<typeof setTimeout> | null;
};

const FOLDER_WATCH_DEBOUNCE_MS = 150;

@Injectable()
export class ChokidarFolderWatchAdapter extends FolderWatchContract {
  private readonly watchedFolders = new Map<string, WatchedFolder>();

  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidation: FileValidationService,
  ) {
    super();
  }

  subscribe(folderPath: string): AsyncGenerator<FolderChangeEvent> {
    const validatedPath = this.fileValidation.validatePath(folderPath);
    const entry = this.acquire(validatedPath);
    const subscriber: FolderWatchSubscriber = { closed: false, queue: [], waiting: null };
    entry.subscribers.add(subscriber);
    this.logger.debug({ folderPath: validatedPath, subscribers: entry.subscribers.size }, 'Cowork folder watcher subscriber attached');
    return this.createIterator(validatedPath, subscriber);
  }

  private acquire(folderPath: string): WatchedFolder {
    const existing = this.watchedFolders.get(folderPath);
    if (existing) return existing;

    const entry: WatchedFolder = {
      path: folderPath,
      watcher: chokidar.watch(folderPath, {
        depth: 0,
        ignoreInitial: true,
        persistent: true,
        usePolling: false,
      }),
      subscribers: new Set(),
      version: 0,
      pendingEventCount: 0,
      debounce: null,
    };

    entry.watcher.on('all', () => this.handleFolderEvent(entry));
    entry.watcher.on('error', (error) => this.handleWatcherError(entry, error));
    this.watchedFolders.set(folderPath, entry);
    this.logger.info({ folderPath }, 'Cowork folder watcher started');
    return entry;
  }

  private createIterator(folderPath: string, subscriber: FolderWatchSubscriber): AsyncGenerator<FolderChangeEvent> {
    const adapter = this;
    const iterator = {
      async next(): Promise<IteratorResult<FolderChangeEvent>> {
        if (subscriber.closed) return { done: true, value: undefined };
        const event = subscriber.queue.shift();
        if (event) return { done: false, value: event };
        return new Promise<IteratorResult<FolderChangeEvent>>((resolve) => {
          subscriber.waiting = resolve;
        });
      },
      async return(value?: FolderChangeEvent): Promise<IteratorResult<FolderChangeEvent>> {
        await adapter.release(folderPath, subscriber);
        return { done: true, value };
      },
      async throw(error?: unknown): Promise<IteratorResult<FolderChangeEvent>> {
        await adapter.release(folderPath, subscriber);
        throw error;
      },
      [Symbol.asyncIterator]() {
        return iterator;
      },
    };
    return iterator as AsyncGenerator<FolderChangeEvent>;
  }

  private handleFolderEvent(entry: WatchedFolder): void {
    entry.pendingEventCount += 1;
    if (entry.debounce) return;
    entry.debounce = setTimeout(() => {
      entry.debounce = null;
      this.publish(entry);
    }, FOLDER_WATCH_DEBOUNCE_MS);
  }

  private publish(entry: WatchedFolder): void {
    const eventCount = entry.pendingEventCount;
    entry.pendingEventCount = 0;
    if (eventCount === 0 || entry.subscribers.size === 0) return;

    entry.version += 1;
    const event: FolderChangeEvent = {
      path: entry.path,
      version: entry.version,
      eventCount,
      changedAt: new Date().toISOString(),
    };

    for (const subscriber of entry.subscribers) {
      this.enqueue(subscriber, event);
    }
  }

  private enqueue(subscriber: FolderWatchSubscriber, event: FolderChangeEvent): void {
    if (subscriber.closed) return;
    const waiting = subscriber.waiting;
    if (waiting) {
      subscriber.waiting = null;
      waiting({ done: false, value: event });
      return;
    }
    subscriber.queue.push(event);
  }

  private handleWatcherError(entry: WatchedFolder, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error({ folderPath: entry.path, error: message }, 'Cowork folder watcher failed');
    const event: FolderChangeEvent = {
      path: entry.path,
      version: entry.version,
      eventCount: Math.max(entry.pendingEventCount, 1),
      changedAt: new Date().toISOString(),
    };
    for (const subscriber of entry.subscribers) {
      this.enqueue(subscriber, event);
    }
  }

  private async release(folderPath: string, subscriber: FolderWatchSubscriber): Promise<void> {
    if (subscriber.closed) return;
    subscriber.closed = true;
    if (subscriber.waiting) {
      subscriber.waiting({ done: true, value: undefined });
      subscriber.waiting = null;
    }
    subscriber.queue = [];

    const entry = this.watchedFolders.get(folderPath);
    if (!entry) return;
    entry.subscribers.delete(subscriber);
    this.logger.debug({ folderPath, subscribers: entry.subscribers.size }, 'Cowork folder watcher subscriber detached');
    if (entry.subscribers.size > 0) return;

    if (entry.debounce) {
      clearTimeout(entry.debounce);
      entry.debounce = null;
    }
    this.watchedFolders.delete(folderPath);
    await entry.watcher.close();
    this.logger.info({ folderPath }, 'Cowork folder watcher stopped');
  }
}
