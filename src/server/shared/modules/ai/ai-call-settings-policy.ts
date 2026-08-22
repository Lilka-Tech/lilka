import type { CallSettings } from 'ai';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

interface ModelWithProvider {
  provider?: { name: string } | null;
}

export function applyAiCallSettingsPolicy(model: ModelWithProvider, settings: CallSettings): CallSettings {
  if (model.provider?.name !== ProviderName.APPLE_INTELLIGENCE) return settings;

  const { topP: _topP, presencePenalty: _presencePenalty, frequencyPenalty: _frequencyPenalty, ...supportedSettings } = settings;
  return supportedSettings;
}
