import { describe, expect, it } from 'bun:test';

describe('FileTree', () => {
  it('module exports FileTree', async () => {
    const mod = await import(
      '@/client/lilka/modes/cowork/components/organisms/FileTree/FileTree.js'
    );
    expect(mod.FileTree || mod.default).toBeDefined();
  });
});
