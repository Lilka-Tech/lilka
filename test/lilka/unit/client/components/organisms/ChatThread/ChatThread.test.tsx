import { describe, expect, it } from 'bun:test';

describe('ChatThread', () => {
  it('module exports ChatThread', async () => {
    const mod = await import(
      '@/client/lilka/modes/cowork/components/organisms/ChatThread/ChatThread.js'
    );
    expect(mod.ChatThread || mod.default).toBeDefined();
  });
});
