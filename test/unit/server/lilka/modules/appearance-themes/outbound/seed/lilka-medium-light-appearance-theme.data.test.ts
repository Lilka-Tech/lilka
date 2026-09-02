import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { LilkaMediumLightAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-medium-light-appearance-theme.data';

describe('LilkaMediumLightAppearanceThemeData', () => {
  it('defines a complete medium-light gray palette with editor metadata', () => {
    const theme = new LilkaMediumLightAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.MEDIUM_LIGHT_NAME);
    expect(theme.tokens).toMatchObject({
      '--lk-bg': '#c6cad0',
      '--lk-bg-2': '#babfc6',
      '--lk-panel': '#d2d6dc',
      '--lk-fg': '#1a1c20',
      '--lk-accent': '#434952',
    });
    expect(theme.editor?.colors).toMatchObject({
      'editor.background': '#cacdd3',
      'editor.foreground': '#1a1c20',
    });
    expect(theme.preview).toEqual({
      background: '#c6cad0',
      foreground: '#1a1c20',
      accent: '#434952',
    });
  });
});
