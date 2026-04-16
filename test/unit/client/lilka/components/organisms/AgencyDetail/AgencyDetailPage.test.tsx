import { describe, expect, it } from 'bun:test';

describe('AgencyDetailPage', () => {
  it('module exports AgencyDetailPage', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/organisms/AgencyDetail/AgencyDetailPage/AgencyDetailPage.js');
    expect(mod.AgencyDetailPage || mod.default).toBeDefined();
  });
});
