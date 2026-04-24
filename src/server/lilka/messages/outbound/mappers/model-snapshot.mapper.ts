import { Injectable } from '@nestjs/common';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ModelSnapshot } from '../../domain/dtos/messages.dto';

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
            authFields: entity.provider.authFields,
          }
        : undefined,
    };
  }
}
