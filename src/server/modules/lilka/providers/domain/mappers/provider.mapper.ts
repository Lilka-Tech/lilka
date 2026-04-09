import type { ProviderEntity } from '../entities/provider.entity';

export function toProviderDto(entity: ProviderEntity) {
  return {
    id: entity.id,
    name: entity.name,
    baseUrl: entity.baseUrl,
    apiKey: entity.apiKey ?? null,
  };
}

export function toProviderDtoList(entities: ProviderEntity[]) {
  return entities.map(toProviderDto);
}
