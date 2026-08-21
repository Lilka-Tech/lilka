import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { LilkaLightAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-light-appearance-theme.data';

describe('LilkaLightAppearanceThemeData', () => {
  it('defines a complete light palette with readable foreground and editor metadata', () => {
    const theme = new LilkaLightAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.LIGHT_NAME);
    expect(theme.tokens).toMatchObject({
      '--lk-bg': '#fcfcfd',
      '--lk-panel': '#ffffff',
      '--lk-fg': '#26232a',
      '--lk-accent': '#7651a8',
    });
    expect(theme.editor?.colors).toMatchObject({
      'editor.background': '#ffffff',
      'editor.foreground': '#26232a',
    });
    expect(theme.preview).toEqual({
      background: '#fcfcfd',
      foreground: '#26232a',
      accent: '#7651a8',
    });
  });
});
