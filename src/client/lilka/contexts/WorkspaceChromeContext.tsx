import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

interface WorkspaceChromeContextValue {
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'lilka:workspaceSidebarCollapsed';
const WorkspaceChromeContext = createContext<WorkspaceChromeContextValue | null>(null);

function readStoredSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function WorkspaceChromeProvider({ children }: { children: ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(readStoredSidebarCollapsed);

  useEffect(() => {
    document.body.dataset.workspaceSidebarCollapsed = sidebarCollapsed ? 'true' : 'false';
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [sidebarCollapsed]);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsedState((current) => !current);
  }, []);

  const value = useMemo<WorkspaceChromeContextValue>(
    () => ({ sidebarCollapsed, setSidebarCollapsed, toggleSidebarCollapsed }),
    [sidebarCollapsed, setSidebarCollapsed, toggleSidebarCollapsed],
  );

  return <WorkspaceChromeContext.Provider value={value}>{children}</WorkspaceChromeContext.Provider>;
}

export function useWorkspaceChrome(): WorkspaceChromeContextValue {
  const ctx = useContext(WorkspaceChromeContext);
  if (!ctx) throw new Error('useWorkspaceChrome must be used within WorkspaceChromeProvider');
  return ctx;
}
