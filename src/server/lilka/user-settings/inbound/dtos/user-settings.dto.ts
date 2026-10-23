import { z } from 'zod';
import type { ModelPreferenceEntity } from '@/server/lilka/user-settings/domain/entities/model-preference.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { ModelPurpose } from '@/server/shared/enums/ai/model-purpose.enum';

export const UpdateUserSettingsSchema = z.object({
  id: z.uuid(),
  defaultTemperature: z.number().min(0).max(2).optional(),
  defaultTopP: z.number().min(0).max(1).optional(),
  defaultPresencePenalty: z.number().min(-2).max(2).optional(),
  defaultFrequencyPenalty: z.number().min(-2).max(2).optional(),
  defaultTimeout: z.number().int().positive().optional(),
  chatTitleEnabled: z.boolean().optional(),
  chatTitleTriggerMessage: z.number().int().min(1).max(10).optional(),
  chatTitleRegenerateEvery: z.number().int().min(2).max(100).nullable().optional(),
  taskTitleEnabled: z.boolean().optional(),
  taskTitleTriggerMessage: z.number().int().min(1).max(10).optional(),
  taskTitleRegenerateEvery: z.number().int().min(2).max(100).nullable().optional(),
  resumeInterruptedTasks: z.boolean().optional(),
  contextWindowCapTokens: z.number().int().positive().nullable().optional(),
  transcriptionBackend: z.enum(['whisper-local', 'openai-compatible']).optional(),
  transcriptionProviderId: z.uuid().nullable().optional(),
  transcriptionModel: z.string().trim().min(1).max(200).nullable().optional(),
  transcriptionCredentialId: z.string().trim().min(1).max(200).nullable().optional(),
  transcriptionWhisperModel: z.enum(['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3']).optional(),
  transcriptionLanguage: z.string().trim().min(2).max(35).nullable().optional(),
  localDisplayName: z.string().trim().min(1).max(80).nullable().optional(),
  interfaceLanguage: z.enum(['en', 'pt', 'es']).optional(),
  fileViewPreset: z.enum(['ide', 'finder', 'doc']).optional(),
  fileViewTypes: z
    .array(z.enum(['markdown', 'image', 'video', 'office', 'code', 'other']))
    .nullable()
    .optional(),
  onboardingCompleted: z.boolean().optional(),
});

export const SyncActiveAccountSchema = z.object({
  clientRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  userId: z.uuid().nullable(),
  displayName: z.string().trim().min(1).max(200).nullable().optional(),
});

export const AddModelPreferenceSchema = z.object({
  settingsId: z.uuid(),
  purpose: z.enum(ModelPurpose),
  modelId: z.uuid(),
});

export const RemoveModelPreferenceSchema = z.object({
  preferenceId: z.uuid(),
  settingsId: z.uuid(),
});

export const QueryUserSettingsSchema = z.uuid().optional();
export const QueryModelPreferencesSchema = z.uuid();

export const UserSettingsResponseSchema = z.object({
  id: z.uuid(),
  activeAccountId: z.uuid().nullable(),
  activeAccountName: z.string().nullable(),
  localDisplayName: z.string().nullable(),
  interfaceLanguage: z.enum(['en', 'pt', 'es']),
  defaultTemperature: z.number().nullable(),
  defaultTopP: z.number().nullable(),
  defaultPresencePenalty: z.number().nullable(),
  defaultFrequencyPenalty: z.number().nullable(),
  defaultTimeout: z.number(),
  lastModelsSyncAt: z.string().nullable().optional(),
  lastModelsSyncedCount: z.number().nullable().optional(),
  lastModelsSyncFailedCount: z.number().nullable().optional(),
  chatTitleEnabled: z.boolean(),
  chatTitleTriggerMessage: z.number(),
  chatTitleRegenerateEvery: z.number().nullable(),
  taskTitleEnabled: z.boolean(),
  taskTitleTriggerMessage: z.number(),
  taskTitleRegenerateEvery: z.number().nullable(),
  resumeInterruptedTasks: z.boolean(),
  contextWindowCapTokens: z.number().int().positive().nullable(),
  transcriptionBackend: z.enum(['whisper-local', 'openai-compatible']),
  transcriptionProviderId: z.uuid().nullable(),
  transcriptionModel: z.string().nullable(),
  transcriptionCredentialId: z.string().nullable(),
  transcriptionWhisperModel: z.enum(['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3']),
  transcriptionLanguage: z.string().nullable(),
  fileViewPreset: z.enum(['ide', 'finder', 'doc']),
  fileViewTypes: z.array(z.enum(['markdown', 'image', 'video', 'office', 'code', 'other'])).nullable(),
  onboardingCompleted: z.boolean(),
});

export const ModelPreferenceResponseSchema = z.object({
  id: z.uuid(),
  purpose: z.enum(ModelPurpose),
  modelId: z.uuid().nullable(),
  settingsId: z.uuid(),
});

export const ModelPreferenceListResponseSchema = ModelPreferenceResponseSchema.array();
export const RemoveModelPreferenceResponseSchema = z.boolean();

export const SaveRemotePreferencesSchema = z.object({
  defaultTemperature: z.number().min(0).max(2).optional(),
  defaultTopP: z.number().min(0).max(1).nullable().optional(),
  defaultPresencePenalty: z.number().min(-2).max(2).nullable().optional(),
  defaultFrequencyPenalty: z.number().min(-2).max(2).nullable().optional(),
  defaultTimeout: z.number().int().positive().optional(),
  chatTitleEnabled: z.boolean().optional(),
  chatTitleTriggerMessage: z.number().int().min(1).max(10).optional(),
  chatTitleRegenerateEvery: z.number().int().min(2).max(100).nullable().optional(),
  taskTitleEnabled: z.boolean().optional(),
  taskTitleTriggerMessage: z.number().int().min(1).max(10).optional(),
  taskTitleRegenerateEvery: z.number().int().min(2).max(100).nullable().optional(),
});

export type UpdateUserSettingsInput = z.infer<typeof UpdateUserSettingsSchema>;
export type SyncActiveAccountInput = z.infer<typeof SyncActiveAccountSchema>;
export type SaveRemotePreferencesInput = z.infer<typeof SaveRemotePreferencesSchema>;
export type AddModelPreferenceInput = z.infer<typeof AddModelPreferenceSchema>;
export type RemoveModelPreferenceInput = z.infer<typeof RemoveModelPreferenceSchema>;
export type UserSettingsResponse = z.infer<typeof UserSettingsResponseSchema>;
export type ModelPreferenceResponse = z.infer<typeof ModelPreferenceResponseSchema>;

export function toUserSettingsResponse(entity: UserSettingsEntity): UserSettingsResponse {
  return {
    id: entity.id,
    activeAccountId: entity.activeAccountId ?? null,
    activeAccountName: entity.activeAccountName ?? null,
    localDisplayName: entity.localDisplayName ?? null,
    interfaceLanguage: (entity.interfaceLanguage || 'en') as UserSettingsResponse['interfaceLanguage'],
    defaultTemperature: entity.defaultTemperature ?? null,
    defaultTopP: entity.defaultTopP ?? null,
    defaultPresencePenalty: entity.defaultPresencePenalty ?? null,
    defaultFrequencyPenalty: entity.defaultFrequencyPenalty ?? null,
    defaultTimeout: entity.defaultTimeout,
    lastModelsSyncAt: entity.lastModelsSyncAt?.toISOString() ?? null,
    lastModelsSyncedCount: entity.lastModelsSyncedCount ?? null,
    lastModelsSyncFailedCount: entity.lastModelsSyncFailedCount ?? null,
    chatTitleEnabled: entity.chatTitleEnabled ?? true,
    chatTitleTriggerMessage: entity.chatTitleTriggerMessage ?? 1,
    chatTitleRegenerateEvery: entity.chatTitleRegenerateEvery ?? null,
    taskTitleEnabled: entity.taskTitleEnabled ?? true,
    taskTitleTriggerMessage: entity.taskTitleTriggerMessage ?? 1,
    taskTitleRegenerateEvery: entity.taskTitleRegenerateEvery ?? null,
    resumeInterruptedTasks: entity.resumeInterruptedTasks ?? true,
    contextWindowCapTokens: entity.contextWindowCapTokens ?? null,
    transcriptionBackend: entity.transcriptionBackend || 'whisper-local',
    transcriptionProviderId: entity.transcriptionProviderId ?? null,
    transcriptionModel: entity.transcriptionModel ?? null,
    transcriptionCredentialId: entity.transcriptionCredentialId ?? null,
    transcriptionWhisperModel: (entity.transcriptionWhisperModel || 'base') as UserSettingsResponse['transcriptionWhisperModel'],
    transcriptionLanguage: entity.transcriptionLanguage?.trim() || null,
    fileViewPreset: (entity.fileViewPreset || 'finder') as UserSettingsResponse['fileViewPreset'],
    fileViewTypes: entity.fileViewTypes ?? null,
    onboardingCompleted: entity.onboardingCompleted ?? false,
  };
}

export function toModelPreferenceResponse(entity: ModelPreferenceEntity, settingsId: string): ModelPreferenceResponse {
  return {
    id: entity.id,
    purpose: entity.purpose as ModelPurpose,
    modelId: entity.model?.id ?? null,
    settingsId: entity.userSettings?.id ?? settingsId,
  };
}

export function toModelPreferenceListResponse(entities: ModelPreferenceEntity[], settingsId: string): ModelPreferenceResponse[] {
  return entities.map((entity) => toModelPreferenceResponse(entity, settingsId));
}
