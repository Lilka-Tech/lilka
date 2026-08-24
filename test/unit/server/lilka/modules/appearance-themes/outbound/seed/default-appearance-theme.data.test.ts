import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { DefaultAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/default-appearance-theme.data';

describe('DefaultAppearanceThemeData', () => {
  it('uses a deep charcoal palette with high-contrast foreground ramps', () => {
    const theme = new DefaultAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.DEFAULT_NAME);
    expect(theme.tokens?.['--lk-bg']).toBe('#121214');
    expect(theme.tokens?.['--lk-bg-2']).toBe('#18181b');
    expect(theme.tokens?.['--lk-panel']).toBe('#18181b');
    expect(theme.preview).toEqual({
      background: '#121214',
      foreground: '#f4f4f5',
      accent: '#0070f3',
    });
  });
});
