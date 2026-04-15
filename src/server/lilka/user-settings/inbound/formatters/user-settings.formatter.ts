import { Injectable } from '@nestjs/common';
import type { ModelPreferenceEntity } from '../../domain/entities/model-preference.entity';
import type { UserSettingsEntity } from '../../domain/entities/user-settings.entity';

@Injectable()
export class UserSettingsFormatter {
  toUserSettingsResponse(entity: UserSettingsEntity) {
    return {
      id: entity.id,
      toolExecutionMode: entity.toolExecutionMode,
      enableStreaming: entity.enableStreaming,
      defaultTemperature: entity.defaultTemperature ?? null,
      defaultMaxTokens: entity.defaultMaxTokens ?? null,
      defaultTopP: entity.defaultTopP ?? null,
      defaultPresencePenalty: entity.defaultPresencePenalty ?? null,
      defaultFrequencyPenalty: entity.defaultFrequencyPenalty ?? null,
      defaultTimeout: entity.defaultTimeout,
    };
  }

  toUserSettingsListResponse(entities: UserSettingsEntity[]) {
    return entities.map((entity) => this.toUserSettingsResponse(entity));
  }

  toModelPreferenceResponse(entity: ModelPreferenceEntity, settingsId: string) {
    return {
      id: entity.id,
      purpose: entity.purpose,
      modelId: entity.model?.id ?? null,
      settingsId: entity.userSettings?.id ?? settingsId,
    };
  }

  toModelPreferenceListResponse(entities: ModelPreferenceEntity[], settingsId: string) {
    return entities.map((entity) => this.toModelPreferenceResponse(entity, settingsId));
  }
}
