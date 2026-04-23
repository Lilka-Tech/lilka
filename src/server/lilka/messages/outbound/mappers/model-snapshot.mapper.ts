import { Injectable } from '@nestjs/common';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ModelSnapshot } from '../../domain/types/model-snapshot.type';

@Injectable()
export class ModelSnapshotMapper {
  toSnapshot(entity: ModelEntity): ModelSnapshot {
    return {
      id: entity.id,
      name: entity.name,
      inputModalities: entity.inputModalities,
      provider: entity.provider
        ? {
            name: entity.provider.name,
            apiKey: entity.provider.apiKey,
            baseUrl: entity.provider.baseUrl,
          }
        : undefined,
    };
  }
}
