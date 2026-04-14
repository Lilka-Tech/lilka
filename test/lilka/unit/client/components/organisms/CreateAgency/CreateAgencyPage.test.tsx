import { describe, expect, it } from 'bun:test';

describe('CreateAgencyPage', () => {
  it('module exports CreateAgencyPage', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/CreateAgency/CreateAgencyPage.js'
    );
    expect(mod.CreateAgencyPage || mod.default).toBeDefined();
  });
});
