import { z } from 'zod';

export const UpdateUserSettingsSchema = z.object({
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

export const AddModelPreferenceSchema = z.object({
  settingsId: z.uuid(),
  purpose: z.string().min(1),
  modelId: z.uuid(),
});

export const RemoveModelPreferenceSchema = z.object({
  preferenceId: z.uuid(),
  settingsId: z.uuid(),
});

export type UpdateUserSettingsInput = z.infer<typeof UpdateUserSettingsSchema>;
export type AddModelPreferenceInput = z.infer<typeof AddModelPreferenceSchema>;
export type RemoveModelPreferenceInput = z.infer<typeof RemoveModelPreferenceSchema>;

export const UserSettingsSchema = z.object({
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

export const ModelPreferenceSchema = z.object({
  id: z.uuid(),
  purpose: z.string(),
  modelId: z.uuid().nullable(),
  settingsId: z.uuid(),
});

export type UserSettingsDto = z.infer<typeof UserSettingsSchema>;
export type ModelPreferenceDto = z.infer<typeof ModelPreferenceSchema>;

export const QueryUserSettingsInput = z.uuid().optional();
export const QueryUserSettingsOutput = UserSettingsSchema;

export const MutationUpdateUserSettingsInput = UpdateUserSettingsSchema;
export const MutationUpdateUserSettingsOutput = UserSettingsSchema;

export const MutationAddModelPreferenceInput = AddModelPreferenceSchema;
export const MutationAddModelPreferenceOutput = ModelPreferenceSchema;

export const MutationRemoveModelPreferenceInput = RemoveModelPreferenceSchema;
export const MutationRemoveModelPreferenceOutput = z.boolean();

export const QueryModelPreferencesInput = z.string();
export const QueryModelPreferencesOutput = ModelPreferenceSchema.array();
