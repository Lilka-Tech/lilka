import { describe, expect, it } from 'bun:test';

describe('CommandsDashboard', () => {
  it('module exports CommandsDashboard', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/CommandsDashboard/CommandsDashboard.js'
    );
    expect(mod.CommandsDashboard || mod.default).toBeDefined();
  });
});
