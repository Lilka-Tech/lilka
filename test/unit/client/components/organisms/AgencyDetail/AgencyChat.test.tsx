import { describe, expect, it } from 'bun:test';

describe('AgencyChat', () => {
  it('module exports AgencyChat', async () => {
    const mod = await import('@/client/components/organisms/AgencyDetail/AgencyChat.js');
    expect(mod.AgencyChat || mod.default).toBeDefined();
  });
});
