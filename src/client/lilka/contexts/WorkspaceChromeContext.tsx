import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

interface WorkspaceChromeContextValue {
  zenMode: boolean;
  setZenMode: (enabled: boolean) => void;
  toggleZenMode: () => void;
}

const ZEN_STORAGE_KEY = 'lilka:zenMode';
const WorkspaceChromeContext = createContext<WorkspaceChromeContextValue | null>(null);

function readStoredZenMode(): boolean {
  try {
    return localStorage.getItem(ZEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function WorkspaceChromeProvider({ children }: { children: ReactNode }) {
  const [zenMode, setZenModeState] = useState(readStoredZenMode);

  useEffect(() => {
    document.body.dataset.zenMode = zenMode ? 'true' : 'false';
    try {
      localStorage.setItem(ZEN_STORAGE_KEY, String(zenMode));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [zenMode]);

  const setZenMode = useCallback((enabled: boolean) => {
    setZenModeState(enabled);
  }, []);

  const toggleZenMode = useCallback(() => {
    setZenModeState((current) => !current);
  }, []);

  const value = useMemo<WorkspaceChromeContextValue>(() => ({ zenMode, setZenMode, toggleZenMode }), [zenMode, setZenMode, toggleZenMode]);

  return <WorkspaceChromeContext.Provider value={value}>{children}</WorkspaceChromeContext.Provider>;
}

export function useWorkspaceChrome(): WorkspaceChromeContextValue {
  const ctx = useContext(WorkspaceChromeContext);
  if (!ctx) throw new Error('useWorkspaceChrome must be used within WorkspaceChromeProvider');
  return ctx;
}
