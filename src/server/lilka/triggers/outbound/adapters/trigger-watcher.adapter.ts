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
        this.logger.warn({ triggerId: trigger.id, pattern: trigger.filePattern }, 'Invalid file pattern');
        return;
      }
    }

    this.logger.info({ triggerId: trigger.id, folderPath: trigger.folderPath, filePattern: trigger.filePattern }, 'Starting file watcher');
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
    this.logger.debug({ triggerId: trigger.id }, 'File watcher started');
  }

  protected stopWatching(triggerId: string): void {
    const entry = this.watchers.get(triggerId);
    if (entry) {
      void entry.watcher.close();
      this.watchers.delete(triggerId);
      this.logger.info({ triggerId }, 'File watcher stopped');
    }
  }

  private handleFileEvent(trigger: TriggerEntity, filePath: string, event: 'add' | 'change'): void {
    const entry = this.watchers.get(trigger.id);
    if (entry?.pattern && !entry.pattern.test(filePath)) return;

    const input = `File ${event === 'add' ? 'added' : 'modified'}: ${filePath}`;
    this.logger.debug({ triggerId: trigger.id, filePath, event }, 'File event detected');
    this.triggerAgency(trigger.agencyId, input);
  }
}
