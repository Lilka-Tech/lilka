import { describe, expect, it } from 'bun:test';

describe('AgentsDashboard', () => {
  it('module exports AgentsDashboard', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/AgentsDashboard/AgentsDashboard.js'
    );
    expect(mod.AgentsDashboard || mod.default).toBeDefined();
  });
});
