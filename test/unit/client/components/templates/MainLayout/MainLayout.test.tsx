import { describe, expect, it } from 'bun:test';

describe('MainLayout', () => {
  it('module exports MainLayout', async () => {
    const mod = await import('@/client/components/templates/MainLayout/MainLayout');
    expect(mod.MainLayout || mod.default).toBeDefined();
  });
});
