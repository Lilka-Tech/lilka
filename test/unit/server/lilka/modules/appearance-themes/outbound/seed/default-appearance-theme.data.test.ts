import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { DefaultAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/default-appearance-theme.data';

describe('DefaultAppearanceThemeData', () => {
  it('uses a softened charcoal palette instead of near-black surfaces', () => {
    const theme = new DefaultAppearanceThemeData().create();

    expect(theme.name).toBe(AppearanceThemeEntity.DEFAULT_NAME);
    expect(theme.tokens?.['--lk-bg']).toBe('#1e1e1e');
    expect(theme.tokens?.['--lk-bg-2']).toBe('#252526');
    expect(theme.tokens?.['--lk-panel']).toBe('#252526');
    expect(theme.preview).toEqual({
      background: '#1e1e1e',
      foreground: '#ededed',
      accent: '#0070f3',
    });
  });
});
