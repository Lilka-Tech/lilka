import { describe, expect, it } from 'bun:test';
import { UserSettingsRouter } from '@/server/modules/lilka/user-settings/inbound/routers/user-settings.router';

describe('UserSettingsRouter', () => {
  it('delegates queryUserSettings to service', async () => {
    const settings = { id: 's-1', toolExecutionMode: 'auto' } as any;

    const router = new UserSettingsRouter({
      getOrCreateUserSettings: async () => settings,
    } as any);

    const result = await router.queryUserSettings();
    expect(result).toEqual(settings);
  });
});
