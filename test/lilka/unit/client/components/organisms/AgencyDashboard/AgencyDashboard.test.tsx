import { describe, expect, it } from 'bun:test';

describe('AgencyDashboard', () => {
  it('module exports AgencyDashboard', async () => {
    const mod = await import('@/client/components/organisms/AgencyDashboard/AgencyDashboard.js');
    expect(mod.AgencyDashboard || mod.default).toBeDefined();
  });
});
