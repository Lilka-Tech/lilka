import { describe, expect, it } from 'bun:test';

describe('AgencyChat', () => {
  it('module exports AgencyChat', async () => {
    const mod = await import(
      '@/client/lilka/modes/cowork/components/organisms/AgencyDetail/AgencyChat.js'
    );
    expect(mod.AgencyChat || mod.default).toBeDefined();
  });
});
