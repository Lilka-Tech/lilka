import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetUserSettingsByIdUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from '@/server/lilka/user-settings/domain/use-cases/query-model-preferences.use-case';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase;
let updateUserSettingsUseCase: UpdateUserSettingsUseCase;
let queryModelPreferencesUseCase: QueryModelPreferencesUseCase;
let settingsRepo: Repository<UserSettingsEntity>;

beforeAll(async () => {
  ({ app } = await createTestApp([modules['user-settings']]));
  getUserSettingsByIdUseCase = app.get(GetUserSettingsByIdUseCase);
  updateUserSettingsUseCase = app.get(UpdateUserSettingsUseCase);
  queryModelPreferencesUseCase = app.get(QueryModelPreferencesUseCase);
  settingsRepo = app.get('UserSettingsEntityRepository');
});

afterAll(async () => {
  await app.close();
});

describe('UserSettings use-cases integration', () => {
  let settingsId: string;

  it('creates settings directly via repository', async () => {
    const settings = settingsRepo.create({
      toolExecutionMode: 'auto',
      enableStreaming: true,
      defaultTemperature: 0.7,
      defaultTimeout: 60000,
    });
    const saved = await settingsRepo.save(settings);
    expect(saved.id).toBeDefined();
    settingsId = saved.id;
  });

  it('queries user settings by id', async () => {
    const found = await getUserSettingsByIdUseCase.execute(settingsId);
    expect(found.id).toBe(settingsId);
    expect(found.toolExecutionMode).toBe('auto');
  });

  it('updates user settings', async () => {
    const updated = await updateUserSettingsUseCase.execute({
      id: settingsId,
      toolExecutionMode: 'manual',
      defaultTemperature: 0.5,
    });
    expect(updated).not.toBeNull();
    expect(updated!.toolExecutionMode).toBe('manual');
    expect(updated!.defaultTemperature).toBeCloseTo(0.5);
  });

  it('queries model preferences', async () => {
    const prefs = await queryModelPreferencesUseCase.execute(settingsId);
    expect(Array.isArray(prefs)).toBe(true);
  });
});
