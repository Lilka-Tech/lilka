import { describe, expect, it } from 'bun:test';

describe('CodeEditorArea', () => {
  it('module exports CodeEditorArea', async () => {
    const mod = await import('@/client/components/organisms/EditorPane/CodeEditorArea');
    expect(mod.CodeEditorArea || mod.default).toBeDefined();
  });
});
