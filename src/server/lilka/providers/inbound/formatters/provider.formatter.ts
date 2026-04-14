import { Injectable } from '@nestjs/common';
import type { ProviderEntity } from '../../domain/entities/provider.entity';

@Injectable()
export class ProviderFormatter {
  toDto(entity: ProviderEntity) {
    return {
      id: entity.id,
      name: entity.name,
      baseUrl: entity.baseUrl,
      apiKey: entity.apiKey ?? null,
    };
  }

  toDtoList(entities: ProviderEntity[]) {
    return entities.map((entity) => this.toDto(entity));
  }
}
