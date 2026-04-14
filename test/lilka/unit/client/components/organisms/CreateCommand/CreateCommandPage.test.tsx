import { describe, expect, it } from 'bun:test';

describe('CreateCommandPage', () => {
  it('module exports CreateCommandPage', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/CreateCommand/CreateCommandPage.js'
    );
    expect(mod.CreateCommandPage || mod.default).toBeDefined();
  });
});
