import { describe, expect, it } from 'bun:test';

describe('SettingsBalloon', () => {
  it('module exports SettingsBalloon', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/SettingsBalloon/SettingsBalloon.js'
    );
    expect(mod.SettingsBalloon || mod.default).toBeDefined();
  });
});
