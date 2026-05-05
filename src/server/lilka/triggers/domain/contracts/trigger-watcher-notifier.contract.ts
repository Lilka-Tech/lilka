import type { TriggerEntity } from '../entities/trigger.entity';

export abstract class TriggerWatcherNotifierContract {
  abstract notifyCreated(trigger: TriggerEntity): void;
  abstract notifyUpdated(trigger: TriggerEntity): void;
  abstract notifyDeleted(trigger: TriggerEntity): void;
}
