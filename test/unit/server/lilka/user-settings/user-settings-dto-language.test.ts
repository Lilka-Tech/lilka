import { describe, expect, it } from 'bun:test';
import { toUserSettingsResponse, UpdateUserSettingsSchema } from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';

describe('user settings interface language', () => {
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
