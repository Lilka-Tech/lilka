import { Injectable } from '@nestjs/common';
import type { TriggerEntity } from '../../domain/entities/trigger.entity';

@Injectable()
export class TriggerFormatter {
  toTriggerResponse(entity: TriggerEntity) {
    return {
      id: entity.id,
      type: entity.type,
      name: entity.name ?? null,
      folderPath: entity.folderPath ?? null,
      agencyId: entity.agencyId,
      isActive: entity.isActive,
      watchForAdditions: entity.watchForAdditions,
      watchForModifications: entity.watchForModifications,
      filePattern: entity.filePattern ?? null,
      cronExpression: entity.cronExpression ?? null,
      timezone: entity.timezone ?? null,
      webhookSlug: entity.webhookSlug ?? null,
      webhookSecret: entity.webhookSecret ?? null,
      webhookPath: entity.webhookSlug ? `/webhook/triggers/${entity.webhookSlug}` : null,
    };
  }

  toTriggerListResponse(entities: TriggerEntity[]) {
    return entities.map((entity) => this.toTriggerResponse(entity));
  }
}
