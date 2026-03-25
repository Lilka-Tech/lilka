import { describe, expect, it } from 'bun:test';

describe('SettingsPanel', () => {
  it('module exports SettingsPanel', async () => {
    const mod = await import('@/client/components/organisms/SettingsPanel/SettingsPanel');
    expect(mod.SettingsPanel || mod.default).toBeDefined();
  });
});
