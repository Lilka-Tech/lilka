import type { ModelEntity } from '../entities/model.entity';

export function toModelDto(entity: ModelEntity) {
  return {
    id: entity.id,
    name: entity.name,
    supportsTools: entity.supportsTools,
    supportsStreaming: entity.supportsStreaming,
    contextWindow: entity.contextWindow ?? null,
    provider: entity.provider
      ? { id: entity.provider.id, name: entity.provider.name }
      : null,
    inputModalities: entity.inputModalities ?? null,
    outputModalities: entity.outputModalities ?? null,
  };
}

export function toModelDtoList(entities: ModelEntity[]) {
  return entities.map(toModelDto);
}
