import type { TriggerEntity } from '../entities/trigger.entity';

export function toTriggerDto(entity: TriggerEntity) {
  return {
    id: entity.id,
    folderPath: entity.folderPath,
    agencyId: entity.agencyId,
    isActive: entity.isActive,
    watchForAdditions: entity.watchForAdditions,
    watchForModifications: entity.watchForModifications,
    filePattern: entity.filePattern ?? null,
  };
}

export function toTriggerDtoList(entities: TriggerEntity[]) {
  return entities.map(toTriggerDto);
}
