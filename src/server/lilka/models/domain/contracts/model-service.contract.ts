import type { Result } from '@/server/shared/types/result-helper.type';
import { ModelEntity } from '../entities/model.entity';

export abstract class ModelServiceContract {
  abstract findById(id: string): Promise<Result<ModelEntity | null>>;
  abstract findByProvider(providerId: string): Promise<ModelEntity[]>;
}
