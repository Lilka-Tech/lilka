import type {
  UpdateUserSettingsInput,
  UserSettingsDto,
} from '@/server/modules/lilka/user-settings/inbound/dtos/user-settings.dtos';

export interface UserSettingsFormState {
  toolExecutionMode: 'auto' | 'manual';
  enableStreaming: boolean;
  defaultTemperature: number;
  defaultMaxTokens: string;
  defaultTopP: string;
  defaultPresencePenalty: string;
  defaultFrequencyPenalty: string;
  defaultTimeout: number;
}

export const DEFAULT_USER_SETTINGS_FORM: UserSettingsFormState = {
  toolExecutionMode: 'auto',
  enableStreaming: true,
  defaultTemperature: 0.7,
  defaultMaxTokens: '',
  defaultTopP: '',
  defaultPresencePenalty: '',
  defaultFrequencyPenalty: '',
  defaultTimeout: 600000,
};

function stringifyOptionalNumber(value: number | null): string {
  return value != null ? String(value) : '';
}

export function createUserSettingsFormState(
  settings?: UserSettingsDto | null,
): UserSettingsFormState {
  if (!settings) {
    return { ...DEFAULT_USER_SETTINGS_FORM };
  }

  return {
    toolExecutionMode: settings.toolExecutionMode,
    enableStreaming: settings.enableStreaming,
    defaultTemperature:
      settings.defaultTemperature ?? DEFAULT_USER_SETTINGS_FORM.defaultTemperature,
    defaultMaxTokens: stringifyOptionalNumber(settings.defaultMaxTokens),
    defaultTopP: stringifyOptionalNumber(settings.defaultTopP),
    defaultPresencePenalty: stringifyOptionalNumber(settings.defaultPresencePenalty),
    defaultFrequencyPenalty: stringifyOptionalNumber(settings.defaultFrequencyPenalty),
    defaultTimeout: settings.defaultTimeout ?? DEFAULT_USER_SETTINGS_FORM.defaultTimeout,
  };
}

export function buildUserSettingsUpdateInput(
  id: string,
  form: UserSettingsFormState,
): UpdateUserSettingsInput {
  return {
    id,
    toolExecutionMode: form.toolExecutionMode,
    enableStreaming: form.enableStreaming,
    defaultTemperature: form.defaultTemperature,
    defaultMaxTokens: form.defaultMaxTokens ? Number(form.defaultMaxTokens) : undefined,
    defaultTopP: form.defaultTopP ? Number(form.defaultTopP) : undefined,
    defaultPresencePenalty: form.defaultPresencePenalty
      ? Number(form.defaultPresencePenalty)
      : undefined,
    defaultFrequencyPenalty: form.defaultFrequencyPenalty
      ? Number(form.defaultFrequencyPenalty)
      : undefined,
    defaultTimeout: form.defaultTimeout,
  };
}
