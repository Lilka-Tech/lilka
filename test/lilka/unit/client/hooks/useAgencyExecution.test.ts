import { describe, expect, it } from 'bun:test';

describe('useExecution', () => {
  it('exports useAgencyExecution from unified module', async () => {
    const mod = await import('@/client/lilka/features/cowork/hooks/useExecution.js');
    expect(mod.useAgencyExecution).toBeDefined();
    expect(mod.useCommandExecution).toBeDefined();
    expect(mod.useExecution).toBeDefined();
  });

  it('exports useAgencyChat from its own module', async () => {
    const mod = await import('@/client/lilka/features/cowork/hooks/useAgencyChat.js');
    expect(mod.useAgencyChat).toBeDefined();
  });
});
