import { describe, expect, it } from 'bun:test';

describe('SettingsPanel', () => {
  it('module exports SettingsPanel', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/SettingsPanel/SettingsPanel.js'
    );
    expect(mod.SettingsPanel || mod.default).toBeDefined();
  });
});
