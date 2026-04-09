import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import { UserSettingsEntity } from '@/server/modules/lilka/user-settings/domain/entities/user-settings.entity';
import { UserSettingsService } from '@/server/modules/lilka/user-settings/domain/services/user-settings.service';
import { createTestApp, modules } from '../setup';

let app: any;
let service: UserSettingsService;
let settingsRepo: Repository<UserSettingsEntity>;

beforeAll(async () => {
  ({ app } = await createTestApp([modules['user-settings']]));
  service = app.get(UserSettingsService);
  settingsRepo = app.get('UserSettingsEntityRepository');
});

afterAll(async () => {
  await app.close();
});

describe('UserSettingsService integration', () => {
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
    const found = await service.getOrCreateUserSettings(settingsId);
    expect(found.id).toBe(settingsId);
    expect(found.toolExecutionMode).toBe('auto');
  });

  it('updates user settings', async () => {
    const updated = await service.updateUserSettings({
      id: settingsId,
      toolExecutionMode: 'manual',
      defaultTemperature: 0.5,
    });
    expect(updated).not.toBeNull();
    expect(updated!.toolExecutionMode).toBe('manual');
    expect(updated!.defaultTemperature).toBeCloseTo(0.5);
  });

  it('queries model preferences', async () => {
    const prefs = await service.queryModelPreferences(settingsId);
    expect(Array.isArray(prefs)).toBe(true);
  });
});
