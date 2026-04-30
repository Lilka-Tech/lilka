import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { trpc } from '../service';

export type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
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
  const activeAppearance = trpc.appearanceRouter.getActiveAppearance.useQuery(undefined, { staleTime: 30_000 });
  const appliedTokenNames = useRef<string[]>([]);
  const activeTheme = activeAppearance.data?.theme ?? null;

  useEffect(() => {
    const root = document.documentElement;
    const effectiveTheme = activeTheme?.modeHint ?? theme;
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
  }, [theme, activeTheme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => (current === 'dark' ? 'light' : 'dark'));
  }, []);

  const value = useMemo<ThemeContextValue>(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
