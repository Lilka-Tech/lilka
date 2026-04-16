import { describe, expect, it } from 'bun:test';

describe('FileExplorerSidebar', () => {
  it('module exports FileExplorerSidebar', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/organisms/FileTree/FileExplorerSidebar/FileExplorerSidebar.js');
    expect(mod.FileExplorerSidebar || mod.default).toBeDefined();
  });
});
