import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FileChangeEvent, FileChangeHandlerContract } from '../contracts/file-change-handler.contract';
import { PersistentFolderWatchContract } from '../contracts/persistent-folder-watch.contract';
import { PersistentWatchConfig, PersistentWatchRegistryContract } from '../contracts/persistent-watch-registry.contract';
import { compileWatchFilePattern } from '../policies/watch-file-pattern.policy';

interface SubscriberEntry {
  config: PersistentWatchConfig;
  pattern?: RegExp;
}

@Injectable()
export class PersistentWatchManagerService implements PersistentWatchRegistryContract, OnModuleInit, OnApplicationShutdown {
  private readonly subscribers = new Map<string, SubscriberEntry>();

  constructor(
    @InjectPinoLogger(PersistentWatchManagerService.name)
    private readonly logger: PinoLogger,
    private readonly folderWatch: PersistentFolderWatchContract,
    private readonly moduleRef: ModuleRef,
  ) {}

  onModuleInit(): void {
    this.folderWatch.setHandler((event) => {
      this.dispatch(event.folderPath, event.filePath, event.event);
    });
  }

  register(config: PersistentWatchConfig): void {
    this.logger.info({ subscriberId: config.subscriberId, folderPath: config.folderPath }, 'Registering persistent watch');

    const pattern = this.compilePattern(config);

    this.folderWatch.acquire(config.folderPath, { filePattern: config.filePattern });
    this.unregisterInternal(config.subscriberId);
    this.subscribers.set(config.subscriberId, { config, pattern });

    this.logger.info({ subscriberId: config.subscriberId }, 'Persistent watch registered');
  }

  update(config: PersistentWatchConfig): void {
    this.logger.info({ subscriberId: config.subscriberId, folderPath: config.folderPath }, 'Updating persistent watch');

    const pattern = this.compilePattern(config);

    const previous = this.subscribers.get(config.subscriberId);
    const changed = !previous || previous.config.folderPath !== config.folderPath || previous.config.filePattern !== config.filePattern;
    if (changed) this.folderWatch.acquire(config.folderPath, { filePattern: config.filePattern });
    if (previous && changed) this.folderWatch.release(previous.config.folderPath, { filePattern: previous.config.filePattern });
    this.subscribers.set(config.subscriberId, { config, pattern });

    this.logger.info({ subscriberId: config.subscriberId }, 'Persistent watch updated');
  }

  unregister(subscriberId: string): void {
    this.logger.info({ subscriberId }, 'Unregistering persistent watch');
    this.unregisterInternal(subscriberId);
    this.logger.info({ subscriberId }, 'Persistent watch unregistered');
  }

  onApplicationShutdown(): void {
    this.subscribers.clear();
  }

  private unregisterInternal(subscriberId: string): void {
    const entry = this.subscribers.get(subscriberId);
    if (!entry) return;

    this.subscribers.delete(subscriberId);
    this.folderWatch.release(entry.config.folderPath, { filePattern: entry.config.filePattern });
  }

  private compilePattern(config: PersistentWatchConfig): RegExp | undefined {
    if (!config.filePattern) return undefined;
    return compileWatchFilePattern(config.filePattern);
  }

  private dispatch(folderPath: string, filePath: string, event: 'add' | 'change'): void {
    for (const entry of this.subscribers.values()) {
      if (entry.config.folderPath !== folderPath) continue;
      if (event === 'add' && !entry.config.watchForAdditions) continue;
      if (event === 'change' && !entry.config.watchForModifications) continue;
      if (entry.pattern && !entry.pattern.test(filePath)) continue;

      const fileChangeEvent: FileChangeEvent = {
        subscriberId: entry.config.subscriberId,
        filePath,
        event,
      };

      void this.notifyHandler(fileChangeEvent);
    }
  }

  private async notifyHandler(event: FileChangeEvent): Promise<void> {
    const fileChangeHandler = this.resolveFileChangeHandler();
    if (!fileChangeHandler) return;

    try {
      await fileChangeHandler.handle(event);
    } catch (error) {
      this.logger.error({ subscriberId: event.subscriberId, filePath: event.filePath, event: event.event, error }, 'File change handler failed');
    }
  }

  private resolveFileChangeHandler(): FileChangeHandlerContract | null {
    try {
      return this.moduleRef.get(FileChangeHandlerContract, { strict: false });
    } catch {
      return null;
    }
  }
}
