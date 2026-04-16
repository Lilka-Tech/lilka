import type { TriggerEntity } from '../entities/trigger.entity';
import type { TriggerCreateData } from '../types/trigger-create-data.type';
import type { TriggerUpdateData } from '../types/trigger-update-data.type';

export abstract class TriggerServiceContract {
  abstract create(data: TriggerCreateData): Promise<TriggerEntity>;
  abstract update(id: string, data: Omit<TriggerUpdateData, 'id'>): Promise<TriggerEntity>;
  abstract delete(id: string): Promise<void>;
  abstract activate(id: string): Promise<void>;
  abstract deactivate(id: string): Promise<void>;
}
