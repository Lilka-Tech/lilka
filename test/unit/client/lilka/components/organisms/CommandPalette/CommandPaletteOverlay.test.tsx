import { describe, expect, it } from 'bun:test';

describe('CommandPaletteOverlay', () => {
  it('module exports CommandPaletteOverlay', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/organisms/CommandPalette/CommandPaletteOverlay/CommandPaletteOverlay.js');
    expect(mod.CommandPaletteOverlay || mod.default).toBeDefined();
  });
});
