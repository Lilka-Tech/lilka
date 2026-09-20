import { describe, expect, it } from 'bun:test';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { toUserSettingsResponse, UpdateUserSettingsSchema } from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';

describe('user settings file view preference DTO', () => {
  const id = '22222222-2222-4222-8222-222222222222';

  // VIEW-04: the update schema is an allow-list — the new fields MUST survive parsing.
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

  // VIEW-04 default: profiles created before the preference existed default to finder.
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

  // VIEW-04: the preference persists — the update use-case forwards the exact payload to the repository.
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
