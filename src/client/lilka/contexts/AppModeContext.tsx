import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type AppMode = 'cowork' | 'scout' | 'forge' | 'console' | 'usage' | 'settings' | 'marketplace' | 'inbox' | 'logs' | 'agents' | 'agencies' | 'projects';

export const APP_MODES: readonly AppMode[] = [
  'cowork',
  'scout',
  'forge',
  'console',
  'usage',
  'settings',
  'marketplace',
  'inbox',
  'logs',
  'agents',
  'agencies',
  'projects',
];

interface AppModeContextValue {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
}

const STORAGE_KEY = 'lilka:mode';
const DEFAULT_MODE: AppMode = 'projects';

const AppModeContext = createContext<AppModeContextValue | null>(null);

const isAppMode = (value: unknown): value is AppMode => typeof value === 'string' && (APP_MODES as readonly string[]).includes(value);

/** Normalizes a persisted mode value, migrating legacy surfaces. */
export const normalizeStoredMode = (raw: string | null): AppMode => {
  if (raw === 'chat' || raw === 'studio' || raw === 'scout') return 'projects';
  if (raw === 'vault' || raw === 'agent-stack') return 'console';
  if (raw === 'code' || raw === 'forge') return 'projects';
  if (raw === 'cowork') return 'projects';
  if (raw === 'browser') return 'console';
  if (raw === 'agents' || raw === 'agencies') return 'projects';
  if (raw === 'workshop' || raw === 'inbox') return 'projects';
  return isAppMode(raw) ? raw : DEFAULT_MODE;
};

const readStoredMode = (): AppMode => {
  try {
    return normalizeStoredMode(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_MODE;
  }
};

interface AppModeProviderProps {
  children: ReactNode;
  initialMode?: AppMode;
}

export function AppModeProvider({ children, initialMode }: AppModeProviderProps) {
  const [mode, setModeState] = useState<AppMode>(() => initialMode ?? readStoredMode());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* ignore */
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
