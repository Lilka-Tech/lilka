import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import * as chokidar from 'chokidar';
import { TaskRepository } from '@/server/modules/lilka/tasks/domain/repositories/task.repository';
import { TaskExecutionService } from '@/server/modules/lilka/tasks/domain/services/task-execution.service';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { TriggerService } from '../../domain/services/trigger.service';

@Injectable()
export class TriggerWatcherAdapter implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TriggerWatcherAdapter.name);
  private readonly watchers = new Map<string, chokidar.FSWatcher>();

  constructor(
    private readonly triggerService: TriggerService,
    private readonly taskRepository: TaskRepository,
    private readonly taskExecution: TaskExecutionService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const activeTriggers = await this.triggerService.queryTriggers();
    for (const trigger of activeTriggers) {
      if (trigger.isActive) {
        this.startWatching(trigger);
      }
    }
  }

  async onApplicationShutdown(): Promise<void> {
    for (const [id] of this.watchers) {
      this.stopWatching(id);
    }
  }

  @OnEvent('trigger.created')
  onTriggerCreated(trigger: TriggerEntity): void {
    if (trigger.isActive) {
      this.startWatching(trigger);
    }
  }

  @OnEvent('trigger.updated')
  onTriggerUpdated(trigger: TriggerEntity): void {
    this.stopWatching(trigger.id);
    if (trigger.isActive) {
      this.startWatching(trigger);
    }
  }

  @OnEvent('trigger.deleted')
  onTriggerDeleted(trigger: TriggerEntity): void {
    this.stopWatching(trigger.id);
  }

  startWatching(trigger: TriggerEntity): void {
    if (trigger.type !== 'file-watch') return;
    if (!trigger.isActive) return;
    if (this.watchers.has(trigger.id)) return;

    if (!trigger.folderPath) return;

    const watcher = chokidar.watch(trigger.folderPath, {
      ignored: /(^|[/\\])\../,
      persistent: true,
      ignoreInitial: true,
    });

    if (trigger.watchForAdditions) {
      watcher.on('add', (path) => this.handleFileEvent(trigger, path, 'add'));
    }
    if (trigger.watchForModifications) {
      watcher.on('change', (path) => this.handleFileEvent(trigger, path, 'change'));
    }

    this.watchers.set(trigger.id, watcher);
    this.logger.log(`Started watching ${trigger.folderPath} for trigger ${trigger.id}`);
  }

  stopWatching(triggerId: string): void {
    const watcher = this.watchers.get(triggerId);
    if (watcher) {
      watcher.close();
      this.watchers.delete(triggerId);
      this.logger.log(`Stopped watching for trigger ${triggerId}`);
    }
  }

  private handleFileEvent(trigger: TriggerEntity, filePath: string, event: 'add' | 'change'): void {
    if (trigger.filePattern) {
      try {
        if (!new RegExp(trigger.filePattern).test(filePath)) return;
      } catch {
        this.logger.warn(`Invalid file pattern for trigger ${trigger.id}: ${trigger.filePattern}`);
        return;
      }
    }
    this.triggerAgency(trigger.agencyId, filePath, event);
  }

  private triggerAgency(agencyId: string, filePath: string, event: 'add' | 'change'): void {
    const input = `File ${event === 'add' ? 'added' : 'modified'}: ${filePath}`;
    this.logger.log(`Triggering agency ${agencyId} — ${input}`);

    void (async () => {
      try {
        const task = await this.taskRepository.create({
          type: 'agency',
          agencyId,
          input,
        });
        if (task) {
          this.taskExecution.executeSafely(task.id);
        }
      } catch (error) {
        this.logger.error(`Agency ${agencyId} execution failed for ${filePath}`, error);
      }
    })();
  }
}
