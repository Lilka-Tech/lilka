import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import * as chokidar from 'chokidar';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { TriggerService } from '../../domain/services/trigger.service';

@Injectable()
export class TriggerWatcherAdapter implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TriggerWatcherAdapter.name);
  private readonly watchers = new Map<string, chokidar.FSWatcher>();

  constructor(
    private readonly triggerService: TriggerService,
    private readonly messageService: MessageService,
    private readonly agencyService: AgencyService,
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
    if (this.watchers.has(trigger.id)) return;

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
    if (trigger.filePattern && !new RegExp(trigger.filePattern).test(filePath)) return;
    this.triggerAgency(trigger.agencyId, filePath, event);
  }

  private triggerAgency(agencyId: string, filePath: string, event: 'add' | 'change'): void {
    const input = `File ${event === 'add' ? 'added' : 'modified'}: ${filePath}`;
    this.logger.log(`Triggering agency ${agencyId} — ${input}`);

    void (async () => {
      try {
        const agency = await this.agencyService.queryAgencyById(agencyId);
        if (!agency) throw new Error(`Agency ${agencyId} not found`);

        const steps = [...agency.steps].sort((a, b) => a.order - b.order);
        let currentInput = input;
        const conversationId = randomUUID();

        for (const step of steps) {
          if (!step.agent) continue;

          const stream = this.messageService.generateStream({
            agentId: step.agent.id,
            conversationId,
            userPrompt: currentInput,
            agencyId,
            stepId: step.id,
          });

          const iterator = stream[Symbol.asyncIterator]();
          while (true) {
            const { value, done } = await iterator.next();
            if (done) {
              currentInput = value;
              break;
            }
          }
        }

        this.logger.log(`Agency ${agencyId} execution completed for ${filePath}`);
      } catch (error) {
        this.logger.error(`Agency ${agencyId} execution failed for ${filePath}`, error);
      }
    })();
  }
}
