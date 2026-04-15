import { Injectable } from '@nestjs/common';
import type { ProviderEntity } from '../../domain/entities/provider.entity';

@Injectable()
export class ProviderFormatter {
  toProviderResponse(entity: ProviderEntity) {
    return {
      id: entity.id,
      name: entity.name,
      baseUrl: entity.baseUrl,
      apiKey: entity.apiKey ?? null,
    };
  }

  toProviderListResponse(entities: ProviderEntity[]) {
    return entities.map((entity) => this.toProviderResponse(entity));
  }
}
