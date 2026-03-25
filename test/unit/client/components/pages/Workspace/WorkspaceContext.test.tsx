import { describe, expect, it } from 'bun:test';

describe('WorkspaceContext', () => {
  it('module exports WorkspaceContext', async () => {
    const mod = await import('@/client/components/pages/Workspace/WorkspaceContext.js');
    expect(mod.WorkspaceProvider || mod.default).toBeDefined();
  });
});
