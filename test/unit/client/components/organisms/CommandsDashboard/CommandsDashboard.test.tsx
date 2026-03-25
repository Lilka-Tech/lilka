import { describe, expect, it } from 'bun:test';

describe('CommandsDashboard', () => {
  it('module exports CommandsDashboard', async () => {
    const mod = await import('@/client/components/organisms/CommandsDashboard/CommandsDashboard');
    expect(mod.CommandsDashboard || mod.default).toBeDefined();
  });
});
