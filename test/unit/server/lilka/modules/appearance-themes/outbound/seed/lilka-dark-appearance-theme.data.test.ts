import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { SolarizedAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-dark-appearance-theme.data';

describe('SolarizedAppearanceThemeData', () => {
  it('defines the purple Solarized palette with full metadata', () => {
    const theme = new SolarizedAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.SOLARIZED_NAME);
    expect(theme.tokens?.['--lk-bg']).toBe('#282a36');
    expect(theme.tokens?.['--lk-accent']).toBe('#bd93f9');
    expect(theme.editor?.colors).toMatchObject({
      'editor.background': '#282a36',
      'editor.foreground': '#f8f8f2',
    });
    expect(theme.preview).toEqual({
      background: '#282a36',
      foreground: '#f8f8f2',
      accent: '#bd93f9',
    });
  });
});
