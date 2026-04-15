import { z } from 'zod';

export class UserSettingsResponseDto {
  static UserSettingsResponse = z.object({
    id: z.uuid(),
    toolExecutionMode: z.enum(['auto', 'manual']),
    enableStreaming: z.boolean(),
    defaultTemperature: z.number().nullable(),
    defaultMaxTokens: z.number().nullable(),
    defaultTopP: z.number().nullable(),
    defaultPresencePenalty: z.number().nullable(),
    defaultFrequencyPenalty: z.number().nullable(),
    defaultTimeout: z.number(),
  });

  static ModelPreferenceResponse = z.object({
    id: z.uuid(),
    purpose: z.string(),
    modelId: z.uuid().nullable(),
    settingsId: z.uuid(),
  });

  static ModelPreferenceListResponse = UserSettingsResponseDto.ModelPreferenceResponse.array();

  static QueryUserSettingsResponse = UserSettingsResponseDto.UserSettingsResponse;
  static MutationUpdateUserSettingsResponse = UserSettingsResponseDto.UserSettingsResponse;
  static MutationAddModelPreferenceResponse = UserSettingsResponseDto.ModelPreferenceResponse;
  static MutationRemoveModelPreferenceResponse = z.boolean();
  static QueryModelPreferencesResponse = UserSettingsResponseDto.ModelPreferenceListResponse;
}
