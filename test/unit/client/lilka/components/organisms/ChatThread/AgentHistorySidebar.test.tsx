import { describe, expect, it } from 'bun:test';

describe('AgentHistorySidebar', () => {
  it('module exports AgentHistorySidebar', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/organisms/ChatThread/AgentHistorySidebar/AgentHistorySidebar.js');
    expect(mod.AgentHistorySidebar || mod.default).toBeDefined();
  });
});
