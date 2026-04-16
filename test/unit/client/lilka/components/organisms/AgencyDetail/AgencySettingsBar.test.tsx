import { describe, expect, it } from 'bun:test';

describe('AgencySettingsBar', () => {
  it('module exports AgencySettingsBar', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/organisms/AgencyDetail/AgencySettingsBar/AgencySettingsBar.js');
    expect(mod.AgencySettingsBar || mod.default).toBeDefined();
  });
});
