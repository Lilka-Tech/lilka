import { describe, expect, it } from 'bun:test';

describe('CreateAgentPage', () => {
  it('module exports CreateAgentPage', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/CreateAgent/CreateAgentPage.js'
    );
    expect(mod.CreateAgentPage || mod.default).toBeDefined();
  });
});
