import { z } from 'zod';
import { ModelPurpose } from '@/server/shared/enums/ai/model-purpose.enum';
import { ToolExecutionMode } from '@/server/shared/enums/tools/tool-execution-mode.enum';

export class UserSettingsResponseDto {
  static UserSettingsResponse = z.object({
    id: z.uuid(),
    toolExecutionMode: z.nativeEnum(ToolExecutionMode),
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
    purpose: z.nativeEnum(ModelPurpose),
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
