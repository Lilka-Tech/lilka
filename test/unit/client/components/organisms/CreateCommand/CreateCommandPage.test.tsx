import { describe, expect, it } from 'bun:test';

describe('CreateCommandPage', () => {
  it('module exports CreateCommandPage', async () => {
    const mod = await import('@/client/components/organisms/CreateCommand/CreateCommandPage');
    expect(mod.CreateCommandPage || mod.default).toBeDefined();
  });
});
