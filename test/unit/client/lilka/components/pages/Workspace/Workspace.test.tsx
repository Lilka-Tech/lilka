import { describe, expect, it } from 'bun:test';

describe('Workspace', () => {
  it('module exports Workspace', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/pages/Workspace/Workspace.js');
    expect(mod.WorkspaceContent || mod.default).toBeDefined();
  });
});
