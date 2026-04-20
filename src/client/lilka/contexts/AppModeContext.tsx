import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type AppMode = 'console' | 'chat' | 'cowork' | 'code';

export const APP_MODES: readonly AppMode[] = ['console', 'chat', 'cowork', 'code'];

interface AppModeContextValue {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
}

const STORAGE_KEY = 'lilka:mode';
const DEFAULT_MODE: AppMode = 'console';

const AppModeContext = createContext<AppModeContextValue | null>(null);

const isAppMode = (value: unknown): value is AppMode => typeof value === 'string' && (APP_MODES as readonly string[]).includes(value);

const readStoredMode = (): AppMode => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return isAppMode(raw) ? raw : DEFAULT_MODE;
  } catch {
    return DEFAULT_MODE;
  }
};

interface AppModeProviderProps {
  children: ReactNode;
  /** Optional override (e.g. when route already pinned a mode). */
  initialMode?: AppMode;
}

export function AppModeProvider({ children, initialMode }: AppModeProviderProps) {
  const [mode, setModeState] = useState<AppMode>(() => initialMode ?? readStoredMode());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* localStorage may be unavailable (private mode); ignore */
    }
  }, [mode]);

  const setMode = useCallback((next: AppMode) => {
    setModeState(next);
  }, []);

  const value = useMemo<AppModeContextValue>(() => ({ mode, setMode }), [mode, setMode]);

  return <AppModeContext.Provider value={value}>{children}</AppModeContext.Provider>;
}

export function useAppMode(): AppModeContextValue {
  const ctx = useContext(AppModeContext);
  if (!ctx) {
    throw new Error('useAppMode must be used within a <AppModeProvider>.');
  }
  return ctx;
}
