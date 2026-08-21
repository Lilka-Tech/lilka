import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ResolvedColorTheme } from '@/server/shared/schemas/appearance-schemas';
import { BUILTIN_COLOR_THEME_ID, ResolvedColorThemeSchema } from '@/server/shared/schemas/appearance-schemas';
import { trpc } from '../service';

export type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  effectiveTheme: Theme;
  colorTheme: ResolvedColorTheme | null;
  themeTokens: Record<string, string>;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const THEME_STORAGE_KEY = 'lilka:theme';
const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredTheme(): Theme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readStoredTheme);
  const effectiveColorTheme = trpc.appearanceThemeRouter.queryActiveAppearanceTheme.useQuery(undefined, { staleTime: 30_000 });
  const appliedTokenNames = useRef<string[]>([]);
  const colorTheme: ResolvedColorTheme | null = effectiveColorTheme.data ? toResolvedColorTheme(effectiveColorTheme.data) : null;
  const activeTheme = colorTheme?.id === BUILTIN_COLOR_THEME_ID ? null : colorTheme;
  const effectiveTheme = activeTheme ? resolveThemeMode(activeTheme) : theme;
  const themeTokens = useMemo(() => activeTheme?.tokens ?? {}, [activeTheme?.tokens]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', effectiveTheme === 'dark');
    root.style.colorScheme = effectiveTheme;

    for (const token of appliedTokenNames.current) root.style.removeProperty(token);
    appliedTokenNames.current = [];
    if (activeTheme) {
      for (const [token, value] of Object.entries(activeTheme.tokens)) {
        root.style.setProperty(token, value);
        appliedTokenNames.current.push(token);
      }
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [theme, activeTheme, effectiveTheme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => (current === 'dark' ? 'light' : 'dark'));
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, effectiveTheme, colorTheme, themeTokens, setTheme, toggleTheme }),
    [theme, effectiveTheme, colorTheme, themeTokens, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}

export function toResolvedColorTheme(value: unknown): ResolvedColorTheme {
  const parsed = ResolvedColorThemeSchema.safeParse(value);
  if (parsed.success) return parsed.data;

  const theme = isRecord(value)
    ? (value as {
        id?: unknown;
        label?: unknown;
        name?: unknown;
        description?: unknown;
        sourceExtensionId?: unknown;
        uiTheme?: unknown;
        tokens?: unknown;
        preview?: unknown;
        warnings?: unknown;
      })
    : {};

  const fallback = {
    id: typeof theme.id === 'string' ? theme.id : BUILTIN_COLOR_THEME_ID,
    label: typeof theme.label === 'string' ? theme.label : typeof theme.name === 'string' ? theme.name : 'Lilka Theme',
    sourceExtensionId: typeof theme.sourceExtensionId === 'string' ? theme.sourceExtensionId : 'builtin',
    uiTheme: isColorUiTheme(theme.uiTheme) ? theme.uiTheme : undefined,
    tokens: isStringRecord(theme.tokens) ? theme.tokens : {},
    preview: isRecord(theme.preview) ? (theme.preview as ResolvedColorTheme['preview']) : undefined,
    warnings: Array.isArray(theme.warnings) ? theme.warnings.filter((warning): warning is string => typeof warning === 'string') : [],
  };

  return ResolvedColorThemeSchema.parse(fallback);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isColorUiTheme(value: unknown): value is ResolvedColorTheme['uiTheme'] {
  return value === 'vs-dark' || value === 'vs-light' || value === 'hc-black' || value === 'hc-light';
}

export function resolveThemeMode(theme: ResolvedColorTheme): Theme {
  if (theme.uiTheme === 'vs-light' || theme.uiTheme === 'hc-light') return 'light';
  if (theme.uiTheme === 'vs-dark' || theme.uiTheme === 'hc-black') return 'dark';

  return isLightColor(theme.tokens['--lk-bg']) ? 'light' : 'dark';
}

function isLightColor(value: string | undefined): boolean {
  const match = value?.match(/^#([0-9a-f]{6})$/i);
  if (!match) return false;

  const rgb = [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16) / 255);
  const linear = rgb.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  return luminance > 0.5;
}
