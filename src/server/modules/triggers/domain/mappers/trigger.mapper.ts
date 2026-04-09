import type { TriggerEntity } from '../entities/trigger.entity';

export function toTriggerDto(entity: TriggerEntity) {
  return {
    id: entity.id,
    type: entity.type ?? 'file-watch',
    folderPath: entity.folderPath ?? null,
    agencyId: entity.agencyId,
    isActive: entity.isActive,
    watchForAdditions: entity.watchForAdditions,
    watchForModifications: entity.watchForModifications,
    filePattern: entity.filePattern ?? null,
    cronExpression: entity.cronExpression ?? null,
    timezone: entity.timezone ?? null,
  };
}

export function toTriggerDtoList(entities: TriggerEntity[]) {
  return entities.map(toTriggerDto);
}
