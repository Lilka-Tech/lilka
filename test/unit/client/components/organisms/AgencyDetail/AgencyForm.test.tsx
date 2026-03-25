import { describe, expect, it } from 'bun:test';

describe('AgencyForm', () => {
  it('module exports AgencyForm', async () => {
    const mod = await import('@/client/components/organisms/AgencyDetail/AgencyForm');
    expect(mod.AgencyForm || mod.default).toBeDefined();
  });
});
