import { Injectable } from '@nestjs/common';
import * as chokidar from 'chokidar';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { BaseTriggerAdapter } from './base-trigger.adapter';

interface WatcherEntry {
  watcher: chokidar.FSWatcher;
  pattern?: RegExp;
}

@Injectable()
export class TriggerWatcherAdapter extends BaseTriggerAdapter {
  private readonly watchers = new Map<string, WatcherEntry>();

  protected supports(trigger: TriggerEntity): boolean {
    return trigger.type === 'file-watch';
  }

  protected startWatching(trigger: TriggerEntity): void {
    if (this.watchers.has(trigger.id)) return;
    if (!trigger.folderPath) return;

    let pattern: RegExp | undefined;
    if (trigger.filePattern) {
      try {
        pattern = new RegExp(trigger.filePattern);
      } catch {
        this.logger.warn(`Invalid file pattern for trigger ${trigger.id}: ${trigger.filePattern}`);
        return;
      }
    }

    const watcher = chokidar.watch(trigger.folderPath, {
      ignored: /(^|[/\\])\../,
      persistent: true,
      ignoreInitial: true,
    });

    if (trigger.watchForAdditions) {
      watcher.on('add', (filePath) => this.handleFileEvent(trigger, filePath, 'add'));
    }
    if (trigger.watchForModifications) {
      watcher.on('change', (filePath) => this.handleFileEvent(trigger, filePath, 'change'));
    }

    this.watchers.set(trigger.id, { watcher, pattern });
    this.logger.info(`Started watching ${trigger.folderPath} for trigger ${trigger.id}`);
  }

  protected stopWatching(triggerId: string): void {
    const entry = this.watchers.get(triggerId);
    if (entry) {
      void entry.watcher.close();
      this.watchers.delete(triggerId);
      this.logger.info(`Stopped watching for trigger ${triggerId}`);
    }
  }

  private handleFileEvent(trigger: TriggerEntity, filePath: string, event: 'add' | 'change'): void {
    const entry = this.watchers.get(trigger.id);
    if (entry?.pattern && !entry.pattern.test(filePath)) return;

    const input = `File ${event === 'add' ? 'added' : 'modified'}: ${filePath}`;
    this.triggerAgency(trigger.agencyId, input);
  }
}
