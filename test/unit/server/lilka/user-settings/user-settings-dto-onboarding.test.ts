import { describe, expect, it } from 'bun:test';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { toUserSettingsResponse, UpdateUserSettingsSchema } from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';

describe('user settings onboarding completion DTO', () => {
  const id = '33333333-3333-4333-8333-333333333333';

  // ONB-05/ONB-08: the update schema is an allow-list — onboardingCompleted MUST survive parsing,
  // otherwise the prompt loops forever and the preference never persists across workspaces.
  it('accepts onboardingCompleted on update (allow-list keeps it)', () => {
    const parsed = UpdateUserSettingsSchema.parse({ id, onboardingCompleted: true });
    expect(parsed.onboardingCompleted).toBe(true);
  });

  it('rejects a non-boolean onboardingCompleted', () => {
    expect(UpdateUserSettingsSchema.safeParse({ id, onboardingCompleted: 'yes' }).success).toBe(false);
  });

  // ONB-01 default: profiles created before the flag existed default to not-completed
  // so the first-run prompt still shows.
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

  // ONB-05: the completion flag persists — the update use-case forwards the exact payload.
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
