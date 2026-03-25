import { describe, expect, it } from 'bun:test';

describe('ChatThread', () => {
  it('module exports ChatThread', async () => {
    const mod = await import('@/client/components/organisms/ChatThread/ChatThread');
    expect(mod.ChatThread || mod.default).toBeDefined();
  });
});
