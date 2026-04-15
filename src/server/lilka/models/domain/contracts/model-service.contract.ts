import type { Result } from '@/server/shared/helpers/result.helper';
import type { ModelEntity } from '../entities/model.entity';

export abstract class ModelServiceContract {
  abstract findAll(): Promise<Result<ModelEntity[]>>;
  abstract findById(id: string): Promise<Result<ModelEntity>>;
  abstract findByIds(ids: string[]): Promise<Result<ModelEntity[]>>;
  abstract findByProvider(providerId: string): Promise<Result<ModelEntity[]>>;
  abstract create(data: Partial<ModelEntity>): Promise<Result<ModelEntity>>;
  abstract update(id: string, data: Partial<ModelEntity>): Promise<Result<ModelEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
}
