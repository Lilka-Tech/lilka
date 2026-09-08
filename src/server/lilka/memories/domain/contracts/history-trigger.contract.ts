import type { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';

/** Lightweight boundary: trigger policy must not import task/agency execution. */
export abstract class HistoryTriggerContract {
  abstract assertRunnable(trigger: TriggerEntity): Promise<unknown>;
  abstract fire(trigger: TriggerEntity): Promise<void>;
}
