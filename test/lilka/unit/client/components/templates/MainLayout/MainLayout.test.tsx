import { describe, expect, it } from 'bun:test';

describe('MainLayout', () => {
  it('module exports MainLayout', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/templates/MainLayout/MainLayout.js'
    );
    expect(mod.MainLayout || mod.default).toBeDefined();
  });
});
