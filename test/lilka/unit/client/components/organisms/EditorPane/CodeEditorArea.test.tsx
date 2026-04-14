import { describe, expect, it } from 'bun:test';

describe('CodeEditorArea', () => {
  it('module exports CodeEditorArea', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/EditorPane/CodeEditorArea.js'
    );
    expect(mod.CodeEditorArea || mod.default).toBeDefined();
  });
});
