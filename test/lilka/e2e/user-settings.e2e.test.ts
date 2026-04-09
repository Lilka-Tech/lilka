import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import { UserSettingsEntity } from '@/server/modules/lilka/user-settings/domain/entities/user-settings.entity';
import { UserSettingsService } from '@/server/modules/lilka/user-settings/domain/services/user-settings.service';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let service: UserSettingsService;
let settingsRepo: Repository<UserSettingsEntity>;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules['user-settings']]));
  service = app.get(UserSettingsService);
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

    const found = await service.getOrCreateUserSettings(saved.id);
    expect(found.id).toBe(saved.id);

    const updated = await service.updateUserSettings({ id: saved.id, toolExecutionMode: 'manual' });
    expect(updated!.toolExecutionMode).toBe('manual');
  });
});
