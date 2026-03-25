import { describe, expect, it } from 'bun:test';

describe('AgencyDetailPage', () => {
  it('module exports AgencyDetailPage', async () => {
    const mod = await import('@/client/components/organisms/AgencyDetail/AgencyDetailPage');
    expect(mod.AgencyDetailPage || mod.default).toBeDefined();
  });
});
