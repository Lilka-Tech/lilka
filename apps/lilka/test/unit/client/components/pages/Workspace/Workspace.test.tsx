import { describe, expect, it } from 'bun:test';

describe('Workspace', () => {
  it('module exports Workspace', async () => {
    const mod = await import('@/client/components/pages/Workspace/Workspace.js');
    expect(mod.Workspace || mod.default).toBeDefined();
  });
});
