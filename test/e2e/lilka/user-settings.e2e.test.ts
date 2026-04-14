import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetUserSettingsByIdUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-user-settings-by-id.use-case';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase;
let updateUserSettingsUseCase: UpdateUserSettingsUseCase;
let settingsRepo: Repository<UserSettingsEntity>;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules['user-settings']]));
  getUserSettingsByIdUseCase = app.get(GetUserSettingsByIdUseCase);
  updateUserSettingsUseCase = app.get(UpdateUserSettingsUseCase);
  settingsRepo = app.get('UserSettingsEntityRepository');
});

afterAll(async () => {
  await app.close();
});

describe('User Settings E2E', () => {
  it('creates and updates settings', async () => {
    const settings = settingsRepo.create({
      toolExecutionMode: 'auto',
      enableStreaming: true,
      defaultTemperature: 0.7,
      defaultTimeout: 60000,
    });
    const saved = await settingsRepo.save(settings);

    const found = await getUserSettingsByIdUseCase.execute(saved.id);
    expect(found.id).toBe(saved.id);

    const updated = await updateUserSettingsUseCase.execute({
      id: saved.id,
      toolExecutionMode: 'manual',
    });
    expect(updated!.toolExecutionMode).toBe('manual');
  });
});
