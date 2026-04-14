import { describe, expect, it } from 'bun:test';

describe('EditorPane', () => {
  it('module exports EditorPane', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/EditorPane/EditorPane.js'
    );
    expect(mod.EditorPane || mod.default).toBeDefined();
  });
});
