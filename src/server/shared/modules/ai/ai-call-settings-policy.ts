import type { CallSettings } from 'ai';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

export class AiCallSettingsPolicy {
  static forModel(model: ModelEntity, settings: CallSettings): CallSettings {
    if (model.provider?.name !== ProviderName.APPLE_INTELLIGENCE) return settings;

    const { topP: _topP, presencePenalty: _presencePenalty, frequencyPenalty: _frequencyPenalty, ...supportedSettings } = settings;
    return supportedSettings;
  }
}
