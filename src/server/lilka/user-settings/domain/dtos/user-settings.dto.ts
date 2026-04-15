import { z } from 'zod';

export class UserSettingsDtoHelper {
  static UpdateUserSettingsSchema = z.object({
    id: z.uuid(),
    toolExecutionMode: z.enum(['auto', 'manual']).optional(),
    enableStreaming: z.boolean().optional(),
    defaultTemperature: z.number().min(0).max(2).optional(),
    defaultMaxTokens: z.number().int().positive().optional(),
    defaultTopP: z.number().min(0).max(1).optional(),
    defaultPresencePenalty: z.number().min(-2).max(2).optional(),
    defaultFrequencyPenalty: z.number().min(-2).max(2).optional(),
    defaultTimeout: z.number().int().positive().optional(),
  });

  static AddModelPreferenceSchema = z.object({
    settingsId: z.uuid(),
    purpose: z.string().min(1),
    modelId: z.uuid(),
  });

  static RemoveModelPreferenceSchema = z.object({
    preferenceId: z.uuid(),
    settingsId: z.uuid(),
  });

  static QueryUserSettingsInput = z.uuid().optional();
  static MutationUpdateUserSettingsInput = UserSettingsDtoHelper.UpdateUserSettingsSchema;
  static MutationAddModelPreferenceInput = UserSettingsDtoHelper.AddModelPreferenceSchema;
  static MutationRemoveModelPreferenceInput = UserSettingsDtoHelper.RemoveModelPreferenceSchema;
  static QueryModelPreferencesInput = z.string();
}

export const UpdateUserSettingsSchema = UserSettingsDtoHelper.UpdateUserSettingsSchema;
export const AddModelPreferenceSchema = UserSettingsDtoHelper.AddModelPreferenceSchema;
export const RemoveModelPreferenceSchema = UserSettingsDtoHelper.RemoveModelPreferenceSchema;

export const QueryUserSettingsInput = UserSettingsDtoHelper.QueryUserSettingsInput;
export const MutationUpdateUserSettingsInput =
  UserSettingsDtoHelper.MutationUpdateUserSettingsInput;
export const MutationAddModelPreferenceInput =
  UserSettingsDtoHelper.MutationAddModelPreferenceInput;
export const MutationRemoveModelPreferenceInput =
  UserSettingsDtoHelper.MutationRemoveModelPreferenceInput;
export const QueryModelPreferencesInput = UserSettingsDtoHelper.QueryModelPreferencesInput;

export type UpdateUserSettingsInput = z.infer<
  typeof UserSettingsDtoHelper.UpdateUserSettingsSchema
>;
export type AddModelPreferenceInput = z.infer<
  typeof UserSettingsDtoHelper.AddModelPreferenceSchema
>;
export type RemoveModelPreferenceInput = z.infer<
  typeof UserSettingsDtoHelper.RemoveModelPreferenceSchema
>;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { UserSettingsResponseDto } from '../../inbound/response-dtos/user-settings.response-dto';
export const UserSettingsSchema = UserSettingsResponseDto.UserSettingsResponse;
export const ModelPreferenceSchema = UserSettingsResponseDto.ModelPreferenceResponse;
export const QueryUserSettingsOutput = UserSettingsResponseDto.QueryUserSettingsResponse;
export const MutationUpdateUserSettingsOutput =
  UserSettingsResponseDto.MutationUpdateUserSettingsResponse;
export const MutationAddModelPreferenceOutput =
  UserSettingsResponseDto.MutationAddModelPreferenceResponse;
export const MutationRemoveModelPreferenceOutput =
  UserSettingsResponseDto.MutationRemoveModelPreferenceResponse;
export const QueryModelPreferencesOutput = UserSettingsResponseDto.QueryModelPreferencesResponse;
export type UserSettingsDto = z.infer<typeof UserSettingsResponseDto.UserSettingsResponse>;
export type ModelPreferenceDto = z.infer<typeof UserSettingsResponseDto.ModelPreferenceResponse>;
