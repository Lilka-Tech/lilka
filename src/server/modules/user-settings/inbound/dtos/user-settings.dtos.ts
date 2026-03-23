import { z } from 'zod';

export const UpdateUserSettingsSchema = z.object({
  id: z.string().min(1),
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
  modelId: z.uuid(),
  settingsId: z.uuid(),
});

export type UserSettingsDto = z.infer<typeof UserSettingsSchema>;
export type ModelPreferenceDto = z.infer<typeof ModelPreferenceSchema>;

export const QueryUserSettings = {
  input: z.uuid().optional(),
  output: UserSettingsSchema,
};

export const MutationUpdateUserSettings = {
  input: UpdateUserSettingsSchema,
  output: UserSettingsSchema,
};

export const MutationAddModelPreference = {
  input: AddModelPreferenceSchema,
  output: ModelPreferenceSchema,
};

export const MutationRemoveModelPreference = {
  input: RemoveModelPreferenceSchema,
  output: z.boolean(),
};

export const QueryModelPreferences = {
  input: z.string(),
  output: ModelPreferenceSchema.array(),
};
