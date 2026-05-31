import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type FolderFileChangeEvent, PersistentFolderWatchContract } from '../../domain/contracts/persistent-folder-watch.contract';

interface FolderEntry {
  watcher: chokidar.FSWatcher;
  refCount: number;
}

@Injectable()
export class ChokidarPersistentWatchAdapter implements PersistentFolderWatchContract, OnApplicationShutdown {
  private readonly folders = new Map<string, FolderEntry>();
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

    this.logger.info({ folderPath }, 'Starting persistent folder watch');
    const watcher = chokidar.watch(folderPath, {
      ignored: /(^|[/\\])\../,
      persistent: true,
      ignoreInitial: true,
    });

    watcher.on('add', (filePath) => this.emit({ folderPath, filePath, event: 'add' }));
    watcher.on('change', (filePath) => this.emit({ folderPath, filePath, event: 'change' }));

    this.folders.set(folderPath, { watcher, refCount: 1 });
    this.logger.debug({ folderPath }, 'Persistent folder watch started');
  }

  release(folderPath: string): void {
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
