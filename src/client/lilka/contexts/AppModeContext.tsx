import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type AppMode = 'code' | 'chat' | 'cowork' | 'management';

export interface ModeConfig {
  id: AppMode;
  label: string;
  icon: string;
}

export const APP_MODES: ModeConfig[] = [
  { id: 'code', label: 'Code', icon: '</>' },
  { id: 'chat', label: 'Chat', icon: '💬' },
  { id: 'cowork', label: 'Cowork', icon: '☆' },
  { id: 'management', label: 'Management', icon: '⚙' },
];

interface AppModeContextValue {
  activeMode: AppMode;
  setActiveMode: (mode: AppMode) => void;
  availableModes: ModeConfig[];
}

const AppModeContext = createContext<AppModeContextValue | null>(null);

function isValidMode(value: string | null): value is AppMode {
  return value === 'code' || value === 'chat' || value === 'cowork' || value === 'management';
}

export function AppModeProvider({ children }: { children: ReactNode }) {
  const [activeMode, setActiveModeState] = useState<AppMode>(() => {
    const stored = localStorage.getItem('lilka:activeMode');
    return isValidMode(stored) ? stored : 'code';
  });

  const setActiveMode = useCallback((mode: AppMode) => {
    setActiveModeState(mode);
    localStorage.setItem('lilka:activeMode', mode);
  }, []);

  const value = useMemo(
    () => ({ activeMode, setActiveMode, availableModes: APP_MODES }),
    [activeMode, setActiveMode],
  );

  return <AppModeContext.Provider value={value}>{children}</AppModeContext.Provider>;
}

export function useAppMode() {
  const ctx = useContext(AppModeContext);
  if (!ctx) throw new Error('useAppMode must be used within AppModeProvider');
  return ctx;
}
