import type { ModelEntity } from '../entities/model.entity';
import type { ModelCreatePayload } from './model-create-payload.type';

export type ModelTransactionalRepository = {
  findByProvider(providerId: string): Promise<ModelEntity[]>;
  createAndSave(data: ModelCreatePayload): Promise<ModelEntity>;
  deleteByIds(ids: string[]): Promise<void>;
};
