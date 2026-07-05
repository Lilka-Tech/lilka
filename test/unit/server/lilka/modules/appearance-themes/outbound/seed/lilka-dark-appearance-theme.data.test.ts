import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { LilkaDarkAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-dark-appearance-theme.data';

describe('LilkaDarkAppearanceThemeData', () => {
  it('defines a Cursor/Vercel-inspired dark palette with full metadata', () => {
    const theme = new LilkaDarkAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.DARK_NAME);
    expect(theme.tokens?.['--lk-bg']).toBe('#0a0a0a');
    expect(theme.tokens?.['--lk-accent']).toBe('#0070f3');
    expect(theme.editor?.colors).toMatchObject({
      'editor.background': '#181818',
      'editor.foreground': '#d4d4d4',
    });
    expect(theme.preview).toEqual({
      background: '#0a0a0a',
      foreground: '#ededed',
      accent: '#0070f3',
    });
  });
});
