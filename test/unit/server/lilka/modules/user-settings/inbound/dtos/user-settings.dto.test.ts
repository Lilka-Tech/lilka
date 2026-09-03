import { describe, expect, it } from 'bun:test';
import { AddModelPreferenceSchema, UpdateUserSettingsSchema } from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';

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

  it('rejects invalid temperature in UpdateUserSettingsSchema', () => {
    const result = UpdateUserSettingsSchema.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440000',
      defaultTemperature: 3.0,
    });
    expect(result.success).toBe(false);
  });

  it('validates local Whisper transcription preferences', () => {
    expect(
      UpdateUserSettingsSchema.safeParse({
        id: '550e8400-e29b-41d4-a716-446655440000',
        transcriptionWhisperModel: 'large-v3',
        transcriptionLanguage: 'pt',
      }).success,
    ).toBe(true);
    expect(
      UpdateUserSettingsSchema.safeParse({
        id: '550e8400-e29b-41d4-a716-446655440000',
        transcriptionWhisperModel: 'whisper-1',
      }).success,
    ).toBe(false);
  });
});
