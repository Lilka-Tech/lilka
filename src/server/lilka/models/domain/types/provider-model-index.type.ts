import type { ModelEntity } from '../entities/model.entity';

export type ProviderModelIndex = {
  all: ModelEntity[];
  byName: Map<string, ModelEntity[]>;
};
