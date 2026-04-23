import { Injectable } from '@nestjs/common';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { UserSettingsSnapshot } from '../../domain/dtos/messages.dto';

@Injectable()
export class UserSettingsSnapshotMapper {
  toSnapshot(entity: UserSettingsEntity): UserSettingsSnapshot {
    return {
      id: entity.id,
      defaultTemperature: entity.defaultTemperature,
      defaultMaxTokens: entity.defaultMaxTokens,
      defaultTopP: entity.defaultTopP,
      defaultPresencePenalty: entity.defaultPresencePenalty,
      defaultFrequencyPenalty: entity.defaultFrequencyPenalty,
      defaultTimeout: entity.defaultTimeout,
    };
  }
}
