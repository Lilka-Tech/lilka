import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TriggerWatcherNotifierContract } from '../../domain/contracts/trigger-watcher-notifier.contract';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';
import { TriggerCronAdapter } from './trigger-cron.adapter';
import { TriggerWatcherAdapter } from './trigger-watcher.adapter';

@Injectable()
export class TriggerWatcherNotifierAdapter implements TriggerWatcherNotifierContract {
  private readonly watchers;

  constructor(
    private readonly logger: PinoLogger,
    triggerWatcher: TriggerWatcherAdapter,
    triggerCron: TriggerCronAdapter,
  ) {
    this.watchers = [triggerWatcher, triggerCron];
  }

  notifyCreated(trigger: TriggerEntity): void {
    this.logger.info({ triggerId: trigger.id }, 'Notifying watchers of trigger creation');
    for (const watcher of this.watchers) {
      watcher.onTriggerCreated(trigger);
    }
  }

  notifyUpdated(trigger: TriggerEntity): void {
    this.logger.info({ triggerId: trigger.id }, 'Notifying watchers of trigger update');
    for (const watcher of this.watchers) {
      watcher.onTriggerUpdated(trigger);
    }
  }

  notifyDeleted(trigger: TriggerEntity): void {
    this.logger.info({ triggerId: trigger.id }, 'Notifying watchers of trigger deletion');
    for (const watcher of this.watchers) {
      watcher.onTriggerDeleted(trigger);
    }
  }
}
