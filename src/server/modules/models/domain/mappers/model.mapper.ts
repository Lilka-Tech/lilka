import type { ModelEntity } from '../entities/model.entity';

export function toModelDto(entity: ModelEntity) {
  return {
    id: entity.id,
    name: entity.name,
    supportsTools: entity.supportsTools,
    supportsStreaming: entity.supportsStreaming,
    contextWindow: entity.contextWindow ?? null,
    inputPricePerToken: Number(entity.inputPricePerToken || 0),
    outputPricePerToken: Number(entity.outputPricePerToken || 0),
    provider: entity.provider
      ? { id: entity.provider.id, name: entity.provider.name }
      : null,
  };
}

export function toModelDtoList(entities: ModelEntity[]) {
  return entities.map(toModelDto);
}
