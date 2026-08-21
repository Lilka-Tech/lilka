import { describe, expect, it } from 'bun:test';
import { resolveThemeMode, toResolvedColorTheme } from '@/client/lilka/contexts/ThemeContext';
import { BUILTIN_COLOR_THEME_ID } from '@/server/shared/schemas/appearance-schemas';

describe('toResolvedColorTheme', () => {
  it('preserves a resolved dark extension theme contract', () => {
    const theme = toResolvedColorTheme({
      id: 'publisher.dark-theme',
      label: 'Dark Theme',
      sourceExtensionId: 'publisher.extension',
      uiTheme: 'vs-dark',
      tokens: { '--lk-bg': '#111111' },
      warnings: ['missing token'],
    });

    expect(theme).toEqual({
      id: 'publisher.dark-theme',
      label: 'Dark Theme',
      sourceExtensionId: 'publisher.extension',
      uiTheme: 'vs-dark',
      tokens: { '--lk-bg': '#111111' },
      warnings: ['missing token'],
    });
  });

  it('infers light mode from a persisted theme background when uiTheme is absent', () => {
    const theme = toResolvedColorTheme({
      id: 'lilka.light',
      name: 'Lilka Light',
      tokens: { '--lk-bg': '#fcfcfd' },
    });

    expect(resolveThemeMode(theme)).toBe('light');
  });

  it('keeps dark persisted themes in dark mode when uiTheme is absent', () => {
    const theme = toResolvedColorTheme({
      id: 'lilka.dark',
      name: 'Lilka Dark',
      tokens: { '--lk-bg': '#0a0a0a' },
    });

    expect(resolveThemeMode(theme)).toBe('dark');
  });

  it('normalizes legacy light theme payloads without artifact fields', () => {
    const theme = toResolvedColorTheme({
      id: 'legacy.light',
      name: 'Legacy Light',
      uiTheme: 'vs-light',
      tokens: { '--lk-bg': '#ffffff' },
    });

    expect(theme.id).toBe('legacy.light');
    expect(theme.label).toBe('Legacy Light');
    expect(theme.sourceExtensionId).toBe('builtin');
    expect(theme.uiTheme).toBe('vs-light');
    expect(theme.warnings).toEqual([]);
    expect('manifestVersion' in theme).toBe(false);
  });

  it('falls back to the built-in theme contract for unknown payloads', () => {
    const theme = toResolvedColorTheme(null);

    expect(theme.id).toBe(BUILTIN_COLOR_THEME_ID);
    expect(theme.label).toBe('Lilka Theme');
    expect(theme.sourceExtensionId).toBe('builtin');
    expect(theme.tokens).toEqual({});
    expect(theme.warnings).toEqual([]);
  });
});
