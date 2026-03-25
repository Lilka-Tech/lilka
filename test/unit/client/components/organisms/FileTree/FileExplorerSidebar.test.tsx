import { describe, expect, it } from 'bun:test';

describe('FileExplorerSidebar', () => {
  it('module exports FileExplorerSidebar', async () => {
    const mod = await import('@/client/components/organisms/FileTree/FileExplorerSidebar');
    expect(mod.FileExplorerSidebar || mod.default).toBeDefined();
  });
});
