import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { FSWatcher } from 'chokidar';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { type FolderFileChangeEvent, PersistentFolderWatchContract } from '../../domain/contracts/persistent-folder-watch.contract';

interface FolderEntry {
  watcher: FSWatcher;
  refCount: number;
}

const loadChokidar = lazyModule(() => import('chokidar'));

@Injectable()
export class ChokidarPersistentWatchAdapter implements PersistentFolderWatchContract, OnApplicationShutdown {
  private readonly folders = new Map<string, FolderEntry>();
  private readonly pendingRefCounts = new Map<string, number>();
  private handler?: (event: FolderFileChangeEvent) => void;

  constructor(
    @InjectPinoLogger(ChokidarPersistentWatchAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  setHandler(handler: (event: FolderFileChangeEvent) => void): void {
    this.handler = handler;
  }

  acquire(folderPath: string): void {
    const existing = this.folders.get(folderPath);
    if (existing) {
      existing.refCount += 1;
      this.logger.debug({ folderPath, refCount: existing.refCount }, 'Folder watch ref count increased');
      return;
    }

    const pendingRefs = (this.pendingRefCounts.get(folderPath) ?? 0) + 1;
    this.pendingRefCounts.set(folderPath, pendingRefs);
    if (pendingRefs > 1) return;
    this.logger.info({ folderPath }, 'Starting persistent folder watch');
    void loadChokidar()
      .then((chokidar) => {
        const refCount = this.pendingRefCounts.get(folderPath) ?? 0;
        this.pendingRefCounts.delete(folderPath);
        if (refCount === 0) return;
        const watcher = chokidar.watch(folderPath, { ignored: /(^|[/\\])\../, persistent: true, ignoreInitial: true });
        watcher.on('add', (filePath) => this.emit({ folderPath, filePath, event: 'add' }));
        watcher.on('change', (filePath) => this.emit({ folderPath, filePath, event: 'change' }));
        this.folders.set(folderPath, { watcher, refCount });
        this.logger.debug({ folderPath }, 'Persistent folder watch started');
      })
      .catch((error) => {
        this.pendingRefCounts.delete(folderPath);
        this.logger.error({ folderPath, error }, 'Persistent folder watch failed to start');
      });
  }

  release(folderPath: string): void {
    const pendingRefs = this.pendingRefCounts.get(folderPath);
    if (pendingRefs !== undefined) {
      if (pendingRefs <= 1) this.pendingRefCounts.delete(folderPath);
      else this.pendingRefCounts.set(folderPath, pendingRefs - 1);
      return;
    }
    const entry = this.folders.get(folderPath);
    if (!entry) return;

    entry.refCount -= 1;
    if (entry.refCount > 0) {
      this.logger.debug({ folderPath, refCount: entry.refCount }, 'Folder watch ref count decreased');
      return;
    }

    void entry.watcher.close();
    this.folders.delete(folderPath);
    this.logger.info({ folderPath }, 'Persistent folder watch stopped');
  }

  onApplicationShutdown(): void {
    this.pendingRefCounts.clear();
    for (const [folderPath, entry] of this.folders.entries()) {
      void entry.watcher.close();
      this.folders.delete(folderPath);
      this.logger.info({ folderPath }, 'Persistent folder watch stopped on shutdown');
    }
  }

  private emit(event: FolderFileChangeEvent): void {
    this.logger.debug(event, 'Folder file event detected');
    this.handler?.(event);
  }
}
