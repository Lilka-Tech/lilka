import { useMemo } from 'react';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { readThemeBackgroundPalette, readThemeBackgroundPaletteFromTokens } from './resolveBackgroundColor';

export function useThemeBackgroundPalette(count = 3): { palette: string[]; themeKey: string } {
  const { colorTheme, themeTokens } = useTheme();
  return useMemo(() => {
    const palette =
      Object.keys(themeTokens).length > 0 ? readThemeBackgroundPaletteFromTokens(themeTokens, count) : readThemeBackgroundPalette(count);
    const themeKey = `${colorTheme?.id ?? 'builtin'}:${palette.join('|')}`;
    return { palette, themeKey };
  }, [colorTheme?.id, themeTokens['--lk-accent'], themeTokens['--lk-accent-2'], count]);
}
