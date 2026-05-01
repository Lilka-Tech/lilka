import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AppMode } from './AppModeContext';

interface WorkspaceChromeContextValue {
  sidebarCollapsed: boolean;
  sidebarWidths: Partial<Record<AppMode, number>>;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarWidth: (mode: AppMode, width: number) => void;
  toggleSidebarCollapsed: () => void;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'lilka:workspaceSidebarCollapsed';
const SIDEBAR_WIDTHS_STORAGE_KEY = 'lilka:workspaceSidebarWidths';
const WorkspaceChromeContext = createContext<WorkspaceChromeContextValue | null>(null);

function readStoredSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredSidebarWidths(): Partial<Record<AppMode, number>> {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTHS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<AppMode, unknown>>;
    const next: Partial<Record<AppMode, number>> = {};
    for (const mode of ['console', 'chat', 'cowork', 'code'] satisfies AppMode[]) {
      const value = parsed[mode];
      if (typeof value === 'number' && Number.isFinite(value)) next[mode] = value;
    }
    return next;
  } catch {
    return {};
  }
}

export function WorkspaceChromeProvider({ children }: { children: ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(readStoredSidebarCollapsed);
  const [sidebarWidths, setSidebarWidths] = useState(readStoredSidebarWidths);

  useEffect(() => {
    document.body.dataset.workspaceSidebarCollapsed = sidebarCollapsed ? 'true' : 'false';
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTHS_STORAGE_KEY, JSON.stringify(sidebarWidths));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [sidebarWidths]);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
  }, []);

  const setSidebarWidth = useCallback((mode: AppMode, width: number) => {
    setSidebarWidths((current) => ({ ...current, [mode]: width }));
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsedState((current) => !current);
  }, []);

  const value = useMemo<WorkspaceChromeContextValue>(
    () => ({ sidebarCollapsed, sidebarWidths, setSidebarCollapsed, setSidebarWidth, toggleSidebarCollapsed }),
    [sidebarCollapsed, sidebarWidths, setSidebarCollapsed, setSidebarWidth, toggleSidebarCollapsed],
  );

  return <WorkspaceChromeContext.Provider value={value}>{children}</WorkspaceChromeContext.Provider>;
}

export function useWorkspaceChrome(): WorkspaceChromeContextValue {
  const ctx = useContext(WorkspaceChromeContext);
  if (!ctx) throw new Error('useWorkspaceChrome must be used within WorkspaceChromeProvider');
  return ctx;
}
