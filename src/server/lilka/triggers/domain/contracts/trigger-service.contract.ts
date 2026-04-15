import type { Result } from '@/server/shared/helpers/result.helper';
import type { TriggerEntity } from '../entities/trigger.entity';

export abstract class TriggerServiceContract {
  abstract findAll(): Promise<Result<TriggerEntity[]>>;
  abstract findById(id: string): Promise<Result<TriggerEntity>>;
  abstract findByType(type: string): Promise<Result<TriggerEntity[]>>;
  abstract create(data: any): Promise<Result<TriggerEntity>>;
  abstract update(id: string, data: any): Promise<Result<TriggerEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
  abstract activate(id: string): Promise<Result<void>>;
  abstract deactivate(id: string): Promise<Result<void>>;
}
