import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { LilkaMediumLightAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-medium-light-appearance-theme.data';

describe('LilkaMediumLightAppearanceThemeData', () => {
  it('defines a complete medium-light gray palette with editor metadata', () => {
    const theme = new LilkaMediumLightAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.MEDIUM_LIGHT_NAME);
    expect(theme.tokens).toMatchObject({
      '--lk-bg': '#dfe1e5',
      '--lk-bg-2': '#d5d8dd',
      '--lk-panel': '#e9eaed',
      '--lk-fg': '#202226',
      '--lk-accent': '#4b5563',
    });
    expect(theme.editor?.colors).toMatchObject({
      'editor.background': '#e3e5e8',
      'editor.foreground': '#202226',
    });
    expect(theme.preview).toEqual({
      background: '#dfe1e5',
      foreground: '#202226',
      accent: '#4b5563',
    });
  });
});
