import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { applyThemeSurfaceTokens, glassColorMix } from '@/client/lilka/lib/glassSurface';

describe('glassSurface', () => {
  it('mixes opaque theme colors into translucent glass paints', () => {
    expect(glassColorMix('#121214', 52)).toBe('color-mix(in oklab, #121214 52%, transparent)');
  });

  it('maps theme surface tokens to solid bases and glass variants on the document root', () => {
    const window = new Window();
    globalThis.document = window.document as unknown as Document;
    const root = document.documentElement;
    const applied = applyThemeSurfaceTokens(root, {
      '--lk-bg': '#282a36',
      '--lk-fg': '#f8f8f2',
    });

    expect(root.style.getPropertyValue('--lk-bg-solid')).toBe('#282a36');
    expect(root.style.getPropertyValue('--lk-bg')).toBe('color-mix(in oklab, #282a36 52%, transparent)');
    expect(root.style.getPropertyValue('--lk-fg')).toBe('#f8f8f2');
    expect(applied).toEqual(['--lk-bg-solid', '--lk-bg', '--lk-fg']);

    for (const token of applied) root.style.removeProperty(token);
  });
});
