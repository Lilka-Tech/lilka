import { Injectable, type OnApplicationShutdown, type OnModuleInit, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ChokidarPersistentWatchAdapter } from '../../outbound/adapters/chokidar-persistent-watch.adapter';
import { FileChangeEvent, FileChangeHandlerContract } from '../contracts/file-change-handler.contract';
import { PersistentWatchConfig, PersistentWatchRegistryContract } from '../contracts/persistent-watch-registry.contract';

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
    private readonly folderWatch: ChokidarPersistentWatchAdapter,
    @Optional() private readonly fileChangeHandler?: FileChangeHandlerContract,
  ) {}

  onModuleInit(): void {
    this.folderWatch.setHandler((event) => {
      this.dispatch(event.folderPath, event.filePath, event.event);
    });
  }

  register(config: PersistentWatchConfig): void {
    this.logger.info({ subscriberId: config.subscriberId, folderPath: config.folderPath }, 'Registering persistent watch');

    const pattern = this.compilePattern(config);
    if (config.filePattern && !pattern) return;

    this.unregisterInternal(config.subscriberId);
    this.subscribers.set(config.subscriberId, { config, pattern });
    this.folderWatch.acquire(config.folderPath);

    this.logger.info({ subscriberId: config.subscriberId }, 'Persistent watch registered');
  }

  update(config: PersistentWatchConfig): void {
    this.logger.info({ subscriberId: config.subscriberId, folderPath: config.folderPath }, 'Updating persistent watch');

    const pattern = this.compilePattern(config);
    if (config.filePattern && !pattern) return;

    const previous = this.subscribers.get(config.subscriberId);
    if (previous && previous.config.folderPath !== config.folderPath) {
      this.folderWatch.release(previous.config.folderPath);
    }

    this.subscribers.set(config.subscriberId, { config, pattern });

    if (!previous || previous.config.folderPath !== config.folderPath) {
      this.folderWatch.acquire(config.folderPath);
    }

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
    this.folderWatch.release(entry.config.folderPath);
  }

  private compilePattern(config: PersistentWatchConfig): RegExp | undefined {
    if (!config.filePattern) return undefined;

    try {
      return new RegExp(config.filePattern);
    } catch {
      this.logger.warn({ subscriberId: config.subscriberId, pattern: config.filePattern }, 'Invalid file pattern');
      return undefined;
    }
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
    if (!this.fileChangeHandler) return;

    try {
      await this.fileChangeHandler.handle(event);
    } catch (error) {
      this.logger.error({ subscriberId: event.subscriberId, filePath: event.filePath, event: event.event, error }, 'File change handler failed');
    }
  }
}
