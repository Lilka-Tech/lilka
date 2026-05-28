import { z } from 'zod';
import { ModelPurpose } from '@/server/shared/enums/ai/model-purpose.enum';
import { ToolExecutionMode } from '@/server/shared/enums/tools/tool-execution-mode.enum';

export class UserSettingsDtoHelper {
  static UpdateUserSettingsSchema = z.object({
    id: z.uuid(),
    toolExecutionMode: z.nativeEnum(ToolExecutionMode).optional(),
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
    purpose: z.nativeEnum(ModelPurpose),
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
export const MutationUpdateUserSettingsInput = UserSettingsDtoHelper.MutationUpdateUserSettingsInput;
export const MutationAddModelPreferenceInput = UserSettingsDtoHelper.MutationAddModelPreferenceInput;
export const MutationRemoveModelPreferenceInput = UserSettingsDtoHelper.MutationRemoveModelPreferenceInput;
export const QueryModelPreferencesInput = UserSettingsDtoHelper.QueryModelPreferencesInput;

export type UpdateUserSettingsInput = z.infer<typeof UserSettingsDtoHelper.UpdateUserSettingsSchema>;
export type AddModelPreferenceInput = z.infer<typeof UserSettingsDtoHelper.AddModelPreferenceSchema>;
export type RemoveModelPreferenceInput = z.infer<typeof UserSettingsDtoHelper.RemoveModelPreferenceSchema>;

export const AddModelPreferenceDataSchema = z.object({
  settingsId: z.string(),
  purpose: z.nativeEnum(ModelPurpose),
  modelId: z.string(),
});
export type AddModelPreferenceData = z.infer<typeof AddModelPreferenceDataSchema>;

export type ModelPreferenceCreatePayload = AddModelPreferenceData;

export const RemoveModelPreferenceDataSchema = z.object({
  preferenceId: z.string(),
  settingsId: z.string(),
});
export type RemoveModelPreferenceData = z.infer<typeof RemoveModelPreferenceDataSchema>;

export const UserSettingsUpdatePayloadSchema = z.object({
  toolExecutionMode: z.nativeEnum(ToolExecutionMode).optional(),
  enableStreaming: z.boolean().optional(),
  defaultTemperature: z.number().optional(),
  defaultMaxTokens: z.number().optional(),
  defaultTopP: z.number().optional(),
  defaultPresencePenalty: z.number().optional(),
  defaultFrequencyPenalty: z.number().optional(),
  defaultTimeout: z.number().optional(),
});
export type UserSettingsUpdatePayload = z.infer<typeof UserSettingsUpdatePayloadSchema>;

export const UserSettingsUpdateDataSchema = UserSettingsUpdatePayloadSchema.extend({
  id: z.string(),
});
export type UserSettingsUpdateData = z.infer<typeof UserSettingsUpdateDataSchema>;
