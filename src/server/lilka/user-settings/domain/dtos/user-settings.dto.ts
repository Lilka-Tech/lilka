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

  static UserSettingsSchema = z.object({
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

  static ModelPreferenceSchema = z.object({
    id: z.uuid(),
    purpose: z.string(),
    modelId: z.uuid().nullable(),
    settingsId: z.uuid(),
  });

  static QueryUserSettingsInput = z.uuid().optional();
  static QueryUserSettingsOutput = UserSettingsDtoHelper.UserSettingsSchema;

  static MutationUpdateUserSettingsInput = UserSettingsDtoHelper.UpdateUserSettingsSchema;
  static MutationUpdateUserSettingsOutput = UserSettingsDtoHelper.UserSettingsSchema;

  static MutationAddModelPreferenceInput = UserSettingsDtoHelper.AddModelPreferenceSchema;
  static MutationAddModelPreferenceOutput = UserSettingsDtoHelper.ModelPreferenceSchema;

  static MutationRemoveModelPreferenceInput = UserSettingsDtoHelper.RemoveModelPreferenceSchema;
  static MutationRemoveModelPreferenceOutput = z.boolean();

  static QueryModelPreferencesInput = z.string();
  static QueryModelPreferencesOutput = UserSettingsDtoHelper.ModelPreferenceSchema.array();
}

export const UpdateUserSettingsSchema = UserSettingsDtoHelper.UpdateUserSettingsSchema;
export const AddModelPreferenceSchema = UserSettingsDtoHelper.AddModelPreferenceSchema;
export const RemoveModelPreferenceSchema = UserSettingsDtoHelper.RemoveModelPreferenceSchema;
export const UserSettingsSchema = UserSettingsDtoHelper.UserSettingsSchema;
export const ModelPreferenceSchema = UserSettingsDtoHelper.ModelPreferenceSchema;

export const QueryUserSettingsInput = UserSettingsDtoHelper.QueryUserSettingsInput;
export const QueryUserSettingsOutput = UserSettingsDtoHelper.QueryUserSettingsOutput;
export const MutationUpdateUserSettingsInput =
  UserSettingsDtoHelper.MutationUpdateUserSettingsInput;
export const MutationUpdateUserSettingsOutput =
  UserSettingsDtoHelper.MutationUpdateUserSettingsOutput;
export const MutationAddModelPreferenceInput =
  UserSettingsDtoHelper.MutationAddModelPreferenceInput;
export const MutationAddModelPreferenceOutput =
  UserSettingsDtoHelper.MutationAddModelPreferenceOutput;
export const MutationRemoveModelPreferenceInput =
  UserSettingsDtoHelper.MutationRemoveModelPreferenceInput;
export const MutationRemoveModelPreferenceOutput =
  UserSettingsDtoHelper.MutationRemoveModelPreferenceOutput;
export const QueryModelPreferencesInput = UserSettingsDtoHelper.QueryModelPreferencesInput;
export const QueryModelPreferencesOutput = UserSettingsDtoHelper.QueryModelPreferencesOutput;

export type UpdateUserSettingsInput = z.infer<
  typeof UserSettingsDtoHelper.UpdateUserSettingsSchema
>;
export type AddModelPreferenceInput = z.infer<
  typeof UserSettingsDtoHelper.AddModelPreferenceSchema
>;
export type RemoveModelPreferenceInput = z.infer<
  typeof UserSettingsDtoHelper.RemoveModelPreferenceSchema
>;
export type UserSettingsDto = z.infer<typeof UserSettingsDtoHelper.UserSettingsSchema>;
export type ModelPreferenceDto = z.infer<typeof UserSettingsDtoHelper.ModelPreferenceSchema>;

// tRPC re-exports: expose Helper members as top-level consts
