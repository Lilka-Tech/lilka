import { Injectable } from '@nestjs/common';
import type { ProviderEntity } from '../../domain/entities/provider.entity';

@Injectable()
export class ProviderFormatter {
  toProviderResponse(entity: ProviderEntity) {
    return {
      id: entity.id,
      name: entity.name,
      baseUrl: entity.baseUrl,
      hasApiKey: Boolean(entity.apiKey),
      authFields:
        entity.authFields?.map((field) => ({
          target: field.target,
          name: field.name,
          prefix: field.prefix ?? null,
          configured: Boolean(field.value),
        })) ?? null,
    };
  }

  toProviderListResponse(entities: ProviderEntity[]) {
    return entities.map((entity) => this.toProviderResponse(entity));
  }
}
