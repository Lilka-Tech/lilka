import { describe, expect, it } from 'bun:test';

describe('AgencyInfo', () => {
  it('module exports AgencyInfo', async () => {
    const mod = await import('@/client/components/organisms/AgencyDetail/AgencyInfo');
    expect(mod.AgencyInfo || mod.default).toBeDefined();
  });
});
