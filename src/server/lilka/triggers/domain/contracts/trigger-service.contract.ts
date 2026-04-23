import type { TriggerEntity } from '../entities/trigger.entity';
import type { TriggerCreateData } from '../dtos/trigger.dto';
import type { TriggerUpdateData } from '../dtos/trigger.dto';

export abstract class TriggerServiceContract {
  abstract create(data: TriggerCreateData): Promise<TriggerEntity>;
  abstract update(id: string, data: Omit<TriggerUpdateData, 'id'>): Promise<TriggerEntity>;
  abstract delete(id: string): Promise<void>;
  abstract activate(id: string): Promise<void>;
  abstract deactivate(id: string): Promise<void>;
}
