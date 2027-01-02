import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/themes/domain/entities/appearance-theme.entity';
import { DefaultAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/default-appearance-theme.data';

describe('DefaultAppearanceThemeData', () => {
  it('uses the flat Lilka v1 light palette with a readable foreground ramp', () => {
    const theme = new DefaultAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.DEFAULT_NAME);
    expect(theme.tokens?.['--lk-bg']).toBe('#f2f2f2');
    expect(theme.tokens?.['--lk-bg-2']).toBe('#e8e8e8');
    expect(theme.tokens?.['--lk-panel']).toBe('#ffffff');
    expect(theme.preview).toEqual({
      background: '#f2f2f2',
      foreground: '#000000',
      accent: '#cbd500',
    });
  });
});
