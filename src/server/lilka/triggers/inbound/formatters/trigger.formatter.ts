import { Injectable } from '@nestjs/common';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';

@Injectable()
export class TriggerFormatter {
  toDto(entity: TriggerEntity) {
    return {
      id: entity.id,
      type: entity.type,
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

  toDtoList(entities: TriggerEntity[]) {
    return entities.map((entity) => this.toDto(entity));
  }
}
