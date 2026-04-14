import { describe, expect, it } from 'bun:test';

describe('AgenciesDashboard', () => {
  it('module exports AgenciesDashboard', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/AgenciesDashboard/AgenciesDashboard.js'
    );
    expect(mod.AgenciesDashboard || mod.default).toBeDefined();
  });
});
