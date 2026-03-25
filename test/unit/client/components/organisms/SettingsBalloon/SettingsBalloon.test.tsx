import { describe, expect, it } from 'bun:test';

describe('SettingsBalloon', () => {
  it('module exports SettingsBalloon', async () => {
    const mod = await import('@/client/components/organisms/SettingsBalloon/SettingsBalloon');
    expect(mod.SettingsBalloon || mod.default).toBeDefined();
  });
});
