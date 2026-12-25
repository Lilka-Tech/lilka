import { describe, expect, it } from 'bun:test';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import {
  AddModelPreferenceSchema,
  SaveRemotePreferencesSchema,
  SyncActiveAccountSchema,
  toUserSettingsResponse,
  UpdateUserSettingsSchema,
} from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';

describe('UserSettings DTOs', () => {
  it('validates UpdateUserSettingsSchema', () => {
    const result = UpdateUserSettingsSchema.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440000',
      defaultTemperature: 0.5,
    });
    expect(result.success).toBe(true);
  });

  it('validates AddModelPreferenceSchema', () => {
    const result = AddModelPreferenceSchema.safeParse({
      settingsId: '550e8400-e29b-41d4-a716-446655440000',
      purpose: 'general',
      modelId: '550e8400-e29b-41d4-a716-446655440001',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid temperature in UpdateUserSettingsSchema and accepts null/optional defaultTemperature in update and remote schemas', () => {
    const result = UpdateUserSettingsSchema.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440000',
      defaultTemperature: 3.0,
    });
    expect(result.success).toBe(false);

    expect(
      UpdateUserSettingsSchema.parse({
        id: '550e8400-e29b-41d4-a716-446655440000',
        defaultTemperature: null,
      }).defaultTemperature,
    ).toBeNull();
    expect(SaveRemotePreferencesSchema.parse({ defaultTemperature: null }).defaultTemperature).toBeNull();
    expect(SaveRemotePreferencesSchema.parse({}).defaultTemperature).toBeUndefined();
    expect(
      toUserSettingsResponse({
        id: '550e8400-e29b-41d4-a716-446655440000',
        defaultTimeout: 300_000,
        interfaceLanguage: 'en',
        fileViewPreset: 'finder',
        onboardingCompleted: false,
      } as never).defaultTemperature,
    ).toBeNull();
  });

  it('validates catalog-backed transcription preferences', () => {
    expect(
      UpdateUserSettingsSchema.safeParse({
        id: '550e8400-e29b-41d4-a716-446655440000',
        transcriptionModelId: '550e8400-e29b-41d4-a716-446655440001',
        transcriptionCredentialId: 'cred-1',
        transcriptionLanguage: 'pt',
      }).success,
    ).toBe(true);
    expect(
      UpdateUserSettingsSchema.safeParse({
        id: '550e8400-e29b-41d4-a716-446655440000',
        transcriptionModelId: 'whisper-1',
      }).success,
    ).toBe(false);
    expect(
      UpdateUserSettingsSchema.safeParse({
        id: '550e8400-e29b-41d4-a716-446655440000',
        transcriptionLanguage: 'p',
      }).success,
    ).toBe(false);
  });

  describe('authorship fields', () => {
    const id = '11111111-1111-4111-8111-111111111111';

    it('accepts a local display name on update', () => {
      const parsed = UpdateUserSettingsSchema.parse({ id, localDisplayName: '  Grace Hopper  ' });
      expect(parsed.localDisplayName).toBe('Grace Hopper');
      expect(UpdateUserSettingsSchema.parse({ id, localDisplayName: null }).localDisplayName).toBeNull();
      expect(UpdateUserSettingsSchema.safeParse({ id, localDisplayName: '' }).success).toBe(false);
    });

    it('accepts an optional display name when syncing an active account', () => {
      expect(SyncActiveAccountSchema.parse({ userId: null }).displayName).toBeUndefined();
      expect(SyncActiveAccountSchema.parse({ userId: id, displayName: 'Ada' }).displayName).toBe('Ada');
    });

    it('exposes localDisplayName and activeAccountName in the response', () => {
      const response = toUserSettingsResponse({
        id,
        activeAccountId: null,
        activeAccountName: null,
        localDisplayName: 'Grace',
        defaultTemperature: 0.7,
        defaultTimeout: 120000,
        transcriptionWhisperModel: 'base',
      } as never);
      expect(response.localDisplayName).toBe('Grace');
      expect(response.activeAccountName).toBeNull();
    });
  });

  describe('file view preference', () => {
    const id = '22222222-2222-4222-8222-222222222222';

    it('accepts fileViewPreset and fileViewTypes on update (allow-list keeps them)', () => {
      const parsed = UpdateUserSettingsSchema.parse({ id, fileViewPreset: 'doc', fileViewTypes: ['markdown'] });
      expect(parsed.fileViewPreset).toBe('doc');
      expect(parsed.fileViewTypes).toEqual(['markdown']);
    });

    it('rejects unknown presets and unknown file-type categories', () => {
      expect(UpdateUserSettingsSchema.safeParse({ id, fileViewPreset: 'spreadsheet' }).success).toBe(false);
      expect(UpdateUserSettingsSchema.safeParse({ id, fileViewTypes: ['sound'] }).success).toBe(false);
    });

    it('accepts a null fileViewTypes (preset decides)', () => {
      expect(UpdateUserSettingsSchema.parse({ id, fileViewTypes: null }).fileViewTypes).toBeNull();
    });

    it('defaults the response preset to finder when the column is empty', () => {
      const response = toUserSettingsResponse({
        id,
        defaultTimeout: 120000,
        transcriptionWhisperModel: 'base',
        interfaceLanguage: 'en',
        defaultTemperature: 0.7,
        fileViewPreset: '',
        fileViewTypes: null,
      } as never);
      expect(response.fileViewPreset).toBe('finder');
      expect(response.fileViewTypes).toBeNull();
    });

    it('persists the parsed preference through the update use-case', async () => {
      const saved: Record<string, unknown>[] = [];
      const repository = {
        updateSettings: async (_id: string, payload: Record<string, unknown>) => {
          saved.push(payload);
        },
      };
      const stored = { id, fileViewPreset: 'ide', fileViewTypes: ['markdown', 'code'] };
      const getById = { execute: async () => stored };
      const logger = { info: () => {} };
      const useCase = new UpdateUserSettingsUseCase(logger as never, repository as never, getById as never);

      const parsed = UpdateUserSettingsSchema.parse({ id, fileViewPreset: 'ide', fileViewTypes: ['markdown', 'code'] });
      const result = await useCase.execute(parsed);

      expect(saved[0]?.fileViewPreset).toBe('ide');
      expect(saved[0]?.fileViewTypes).toEqual(['markdown', 'code']);
      expect(result?.fileViewPreset).toBe('ide');
      expect(result?.fileViewTypes).toEqual(['markdown', 'code']);
    });
  });

  describe('interface language', () => {
    const id = '8f5cf9ad-d44e-4d52-aa95-a92df09fd1e8';

    it('accepts only the three supported interface languages', () => {
      expect(UpdateUserSettingsSchema.parse({ id, interfaceLanguage: 'pt' }).interfaceLanguage).toBe('pt');
      expect(UpdateUserSettingsSchema.safeParse({ id, interfaceLanguage: 'fr' }).success).toBe(false);
    });

    it('returns English for profiles created before the preference existed', () => {
      const response = toUserSettingsResponse({
        id,
        defaultTimeout: 120000,
        chatTitleEnabled: true,
        chatTitleTriggerMessage: 1,
        taskTitleEnabled: true,
        taskTitleTriggerMessage: 1,
        resumeInterruptedTasks: true,
        transcriptionWhisperModel: 'base',
        interfaceLanguage: '',
        defaultTemperature: 0.7,
      });
      expect(response.interfaceLanguage).toBe('en');
    });
  });

  describe('onboarding completion', () => {
    const id = '33333333-3333-4333-8333-333333333333';

    it('accepts onboardingCompleted on update (allow-list keeps it)', () => {
      const parsed = UpdateUserSettingsSchema.parse({ id, onboardingCompleted: true });
      expect(parsed.onboardingCompleted).toBe(true);
    });

    it('rejects a non-boolean onboardingCompleted', () => {
      expect(UpdateUserSettingsSchema.safeParse({ id, onboardingCompleted: 'yes' }).success).toBe(false);
    });

    it('defaults the response onboardingCompleted to false when the column is empty', () => {
      const response = toUserSettingsResponse({
        id,
        defaultTimeout: 120000,
        transcriptionWhisperModel: 'base',
        interfaceLanguage: 'en',
        defaultTemperature: 0.7,
        fileViewPreset: 'finder',
        fileViewTypes: null,
      } as never);
      expect(response.onboardingCompleted).toBe(false);
    });

    it('persists onboardingCompleted through the update use-case', async () => {
      const saved: Record<string, unknown>[] = [];
      const repository = {
        updateSettings: async (_id: string, payload: Record<string, unknown>) => {
          saved.push(payload);
        },
      };
      const stored = { id, onboardingCompleted: true, fileViewPreset: 'finder', fileViewTypes: null };
      const getById = { execute: async () => stored };
      const logger = { info: () => {} };
      const useCase = new UpdateUserSettingsUseCase(logger as never, repository as never, getById as never);

      const parsed = UpdateUserSettingsSchema.parse({ id, onboardingCompleted: true });
      const result = await useCase.execute(parsed);

      expect(saved[0]?.onboardingCompleted).toBe(true);
      expect(result?.onboardingCompleted).toBe(true);
    });
  });
});
