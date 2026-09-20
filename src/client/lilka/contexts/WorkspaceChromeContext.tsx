import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AppMode } from './AppModeContext';

export type WorkspacePanelSizeKey = 'codeChatSide' | 'codeChatBottom' | 'coworkChatSide';
export type CodeSidebarTab = 'files' | 'changes';

interface WorkspaceChromeContextValue {
  workConversationFocus: boolean;
  setWorkConversationFocus: (focused: boolean) => void;
  sidebarCollapsed: boolean;
  sidebarWidths: Partial<Record<AppMode, number>>;
  panelSizes: Partial<Record<WorkspacePanelSizeKey, number>>;
  codeSidebarHidden: boolean;
  workLeftSidebarHidden: boolean;
  chatSidebarHidden: boolean;
  agenciesSidebarHidden: boolean;
  harnessNavigationHidden: boolean;
  workshopExplorerHidden: boolean;
  coworkChatHidden: boolean;
  codeSidebarTab: CodeSidebarTab;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarWidth: (mode: AppMode, width: number) => void;
  setPanelSize: (key: WorkspacePanelSizeKey, size: number) => void;
  toggleSidebarCollapsed: () => void;
  setCodeSidebarHidden: (hidden: boolean) => void;
  toggleCodeSidebarHidden: () => void;
  setWorkLeftSidebarHidden: (hidden: boolean) => void;
  toggleWorkLeftSidebarHidden: () => void;
  setChatSidebarHidden: (hidden: boolean) => void;
  toggleChatSidebarHidden: () => void;
  setAgenciesSidebarHidden: (hidden: boolean) => void;
  toggleAgenciesSidebarHidden: () => void;
  setHarnessNavigationHidden: (hidden: boolean) => void;
  toggleHarnessNavigationHidden: () => void;
  setWorkshopExplorerHidden: (hidden: boolean) => void;
  toggleWorkshopExplorerHidden: () => void;
  consoleListSidebarHidden: boolean;
  setConsoleListSidebarHidden: (hidden: boolean) => void;
  toggleConsoleListSidebarHidden: () => void;
  setCoworkChatHidden: (hidden: boolean) => void;
  toggleCoworkChatHidden: () => void;
  setCodeSidebarTab: (tab: CodeSidebarTab) => void;
  toggleCodeSidebarTab: () => void;
  showCoworkChangesTab: () => void;
}

const WORK_CONVERSATION_FOCUS_STORAGE_KEY = 'lilka:work:conversationFocus';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'lilka:workspaceSidebarCollapsed';
const CODE_SIDEBAR_HIDDEN_STORAGE_KEY = 'lilka:codeSidebarHidden';
const WORK_LEFT_SIDEBAR_HIDDEN_STORAGE_KEY = 'lilka:workLeftSidebarHidden';
const CHAT_SIDEBAR_HIDDEN_STORAGE_KEY = 'lilka:chatSidebarHidden';
const AGENCIES_SIDEBAR_HIDDEN_STORAGE_KEY = 'lilka:agenciesSidebarHidden';
const HARNESS_NAVIGATION_HIDDEN_STORAGE_KEY = 'lilka:harnessNavigationHidden';
const WORKSHOP_EXPLORER_HIDDEN_STORAGE_KEY = 'lilka:workshopExplorerHidden';
const CONSOLE_LIST_SIDEBAR_HIDDEN_STORAGE_KEY = 'lilka:consoleListSidebarHidden';
const COWORK_CHAT_HIDDEN_STORAGE_KEY = 'lilka:coworkChatHidden';
const CODE_SIDEBAR_TAB_STORAGE_KEY = 'lilka:codeSidebarTab';
const SIDEBAR_WIDTHS_STORAGE_KEY = 'lilka:workspaceSidebarWidths';
const PANEL_SIZES_STORAGE_KEY = 'lilka:workspacePanelSizes';
const WorkspaceChromeContext = createContext<WorkspaceChromeContextValue | null>(null);

function readStoredSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredCodeSidebarHidden(): boolean {
  try {
    return localStorage.getItem(CODE_SIDEBAR_HIDDEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredChatSidebarHidden(): boolean {
  try {
    return localStorage.getItem(CHAT_SIDEBAR_HIDDEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredAgenciesSidebarHidden(): boolean {
  try {
    return localStorage.getItem(AGENCIES_SIDEBAR_HIDDEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredBoolean(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

function readStoredConsoleListSidebarHidden(): boolean {
  try {
    return localStorage.getItem(CONSOLE_LIST_SIDEBAR_HIDDEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredCoworkChatHidden(): boolean {
  try {
    return localStorage.getItem(COWORK_CHAT_HIDDEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredCodeSidebarTab(): CodeSidebarTab {
  try {
    const stored = localStorage.getItem(CODE_SIDEBAR_TAB_STORAGE_KEY);
    return stored === 'changes' ? 'changes' : 'files';
  } catch {
    return 'files';
  }
}

function readStoredSidebarWidths(): Partial<Record<AppMode, number>> {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTHS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<string, unknown>>;
    const next: Partial<Record<AppMode, number>> = {};
    for (const mode of ['cowork', 'scout', 'forge', 'console', 'marketplace', 'logs', 'agents', 'agencies', 'projects'] satisfies AppMode[]) {
      // Back-compat: read legacy keys.
      let value = parsed[mode];
      if (mode === 'scout' && value === undefined) value = parsed.studio ?? parsed.chat;
      if (mode === 'console' && value === undefined) value = parsed.vault;
      if (mode === 'forge' && value === undefined) value = parsed.code;
      if (typeof value === 'number' && Number.isFinite(value)) next[mode] = value;
    }
    return next;
  } catch {
    return {};
  }
}

function readStoredPanelSizes(): Partial<Record<WorkspacePanelSizeKey, number>> {
  try {
    const raw = localStorage.getItem(PANEL_SIZES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<WorkspacePanelSizeKey, unknown>>;
    const next: Partial<Record<WorkspacePanelSizeKey, number>> = {};
    for (const key of ['codeChatSide', 'codeChatBottom', 'coworkChatSide'] satisfies WorkspacePanelSizeKey[]) {
      const value = parsed[key];
      if (typeof value === 'number' && Number.isFinite(value)) next[key] = value;
    }
    return next;
  } catch {
    return {};
  }
}

export function WorkspaceChromeProvider({ children }: { children: ReactNode }) {
  const [workConversationFocus, setWorkConversationFocus] = useState(() => readStoredBoolean(WORK_CONVERSATION_FOCUS_STORAGE_KEY));
  useEffect(() => {
    try {
      localStorage.setItem(WORK_CONVERSATION_FOCUS_STORAGE_KEY, String(workConversationFocus));
    } catch {
      /* Storage may be unavailable. */
    }
  }, [workConversationFocus]);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(readStoredSidebarCollapsed);
  const [codeSidebarHidden, setCodeSidebarHiddenState] = useState(readStoredCodeSidebarHidden);
  const [workLeftSidebarHidden, setWorkLeftSidebarHiddenState] = useState(() => readStoredBoolean(WORK_LEFT_SIDEBAR_HIDDEN_STORAGE_KEY));
  const [chatSidebarHidden, setChatSidebarHiddenState] = useState(readStoredChatSidebarHidden);
  const [agenciesSidebarHidden, setAgenciesSidebarHiddenState] = useState(readStoredAgenciesSidebarHidden);
  const [harnessNavigationHidden, setHarnessNavigationHiddenState] = useState(() => readStoredBoolean(HARNESS_NAVIGATION_HIDDEN_STORAGE_KEY));
  const [workshopExplorerHidden, setWorkshopExplorerHiddenState] = useState(() => readStoredBoolean(WORKSHOP_EXPLORER_HIDDEN_STORAGE_KEY));
  const [consoleListSidebarHidden, setConsoleListSidebarHiddenState] = useState(readStoredConsoleListSidebarHidden);
  const [coworkChatHidden, setCoworkChatHiddenState] = useState(readStoredCoworkChatHidden);
  const [codeSidebarTab, setCodeSidebarTabState] = useState<CodeSidebarTab>(readStoredCodeSidebarTab);
  const [sidebarWidths, setSidebarWidths] = useState(readStoredSidebarWidths);
  const [panelSizes, setPanelSizes] = useState(readStoredPanelSizes);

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

  useEffect(() => {
    try {
      localStorage.setItem(CODE_SIDEBAR_HIDDEN_STORAGE_KEY, String(codeSidebarHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [codeSidebarHidden]);

  useEffect(() => {
    document.body.dataset.workLeftSidebarHidden = workLeftSidebarHidden ? 'true' : 'false';
    try {
      localStorage.setItem(WORK_LEFT_SIDEBAR_HIDDEN_STORAGE_KEY, String(workLeftSidebarHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [workLeftSidebarHidden]);

  useEffect(() => {
    document.body.dataset.codeSidebarHidden = codeSidebarHidden ? 'true' : 'false';
  }, [codeSidebarHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_SIDEBAR_HIDDEN_STORAGE_KEY, String(chatSidebarHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [chatSidebarHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(AGENCIES_SIDEBAR_HIDDEN_STORAGE_KEY, String(agenciesSidebarHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [agenciesSidebarHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(HARNESS_NAVIGATION_HIDDEN_STORAGE_KEY, String(harnessNavigationHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [harnessNavigationHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(WORKSHOP_EXPLORER_HIDDEN_STORAGE_KEY, String(workshopExplorerHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [workshopExplorerHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(CONSOLE_LIST_SIDEBAR_HIDDEN_STORAGE_KEY, String(consoleListSidebarHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [consoleListSidebarHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(COWORK_CHAT_HIDDEN_STORAGE_KEY, String(coworkChatHidden));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [coworkChatHidden]);

  useEffect(() => {
    try {
      localStorage.setItem(CODE_SIDEBAR_TAB_STORAGE_KEY, codeSidebarTab);
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [codeSidebarTab]);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_SIZES_STORAGE_KEY, JSON.stringify(panelSizes));
    } catch {
      /* localStorage may be unavailable; ignore */
    }
  }, [panelSizes]);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
  }, []);

  const setSidebarWidth = useCallback((mode: AppMode, width: number) => {
    setSidebarWidths((current) => ({ ...current, [mode]: width }));
  }, []);

  const setPanelSize = useCallback((key: WorkspacePanelSizeKey, size: number) => {
    setPanelSizes((current) => ({ ...current, [key]: size }));
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsedState((current) => !current);
  }, []);

  const setCodeSidebarHidden = useCallback((hidden: boolean) => {
    setCodeSidebarHiddenState(hidden);
  }, []);

  const toggleCodeSidebarHidden = useCallback(() => {
    setCodeSidebarHiddenState((current) => !current);
  }, []);

  const setWorkLeftSidebarHidden = useCallback((hidden: boolean) => {
    setWorkLeftSidebarHiddenState(hidden);
  }, []);

  const toggleWorkLeftSidebarHidden = useCallback(() => {
    setWorkLeftSidebarHiddenState((current) => !current);
  }, []);

  const setChatSidebarHidden = useCallback((hidden: boolean) => {
    setChatSidebarHiddenState(hidden);
  }, []);

  const toggleChatSidebarHidden = useCallback(() => {
    setChatSidebarHiddenState((current) => !current);
  }, []);

  const setAgenciesSidebarHidden = useCallback((hidden: boolean) => {
    setAgenciesSidebarHiddenState(hidden);
  }, []);

  const toggleAgenciesSidebarHidden = useCallback(() => {
    setAgenciesSidebarHiddenState((current) => !current);
  }, []);

  const setHarnessNavigationHidden = useCallback((hidden: boolean) => {
    setHarnessNavigationHiddenState(hidden);
  }, []);

  const toggleHarnessNavigationHidden = useCallback(() => {
    setHarnessNavigationHiddenState((current) => !current);
  }, []);

  const setWorkshopExplorerHidden = useCallback((hidden: boolean) => {
    setWorkshopExplorerHiddenState(hidden);
  }, []);

  const toggleWorkshopExplorerHidden = useCallback(() => {
    setWorkshopExplorerHiddenState((current) => !current);
  }, []);

  const setConsoleListSidebarHidden = useCallback((hidden: boolean) => {
    setConsoleListSidebarHiddenState(hidden);
  }, []);

  const toggleConsoleListSidebarHidden = useCallback(() => {
    setConsoleListSidebarHiddenState((current) => !current);
  }, []);

  const setCoworkChatHidden = useCallback((hidden: boolean) => {
    setCoworkChatHiddenState(hidden);
  }, []);

  const toggleCoworkChatHidden = useCallback(() => {
    setCoworkChatHiddenState((current) => !current);
  }, []);

  const setCodeSidebarTab = useCallback((tab: CodeSidebarTab) => {
    setCodeSidebarTabState(tab);
  }, []);

  const toggleCodeSidebarTab = useCallback(() => {
    setCodeSidebarTabState((current) => (current === 'changes' ? 'files' : 'changes'));
  }, []);

  const showCoworkChangesTab = useCallback(() => {
    setCodeSidebarHiddenState(false);
    setCodeSidebarTabState('changes');
  }, []);

  const value = useMemo<WorkspaceChromeContextValue>(
    () => ({
      workConversationFocus,
      setWorkConversationFocus,
      sidebarCollapsed,
      sidebarWidths,
      panelSizes,
      codeSidebarHidden,
      workLeftSidebarHidden,
      chatSidebarHidden,
      agenciesSidebarHidden,
      harnessNavigationHidden,
      workshopExplorerHidden,
      consoleListSidebarHidden,
      coworkChatHidden,
      codeSidebarTab,
      setSidebarCollapsed,
      setSidebarWidth,
      setPanelSize,
      toggleSidebarCollapsed,
      setCodeSidebarHidden,
      toggleCodeSidebarHidden,
      setWorkLeftSidebarHidden,
      toggleWorkLeftSidebarHidden,
      setChatSidebarHidden,
      toggleChatSidebarHidden,
      setAgenciesSidebarHidden,
      toggleAgenciesSidebarHidden,
      setHarnessNavigationHidden,
      toggleHarnessNavigationHidden,
      setWorkshopExplorerHidden,
      toggleWorkshopExplorerHidden,
      setConsoleListSidebarHidden,
      toggleConsoleListSidebarHidden,
      setCoworkChatHidden,
      toggleCoworkChatHidden,
      setCodeSidebarTab,
      toggleCodeSidebarTab,
      showCoworkChangesTab,
    }),
    [
      workConversationFocus,
      codeSidebarHidden,
      codeSidebarTab,
      chatSidebarHidden,
      agenciesSidebarHidden,
      workLeftSidebarHidden,
      harnessNavigationHidden,
      workshopExplorerHidden,
      consoleListSidebarHidden,
      coworkChatHidden,
      panelSizes,
      setCodeSidebarHidden,
      setWorkLeftSidebarHidden,
      toggleWorkLeftSidebarHidden,
      setChatSidebarHidden,
      setAgenciesSidebarHidden,
      setConsoleListSidebarHidden,
      setCoworkChatHidden,
      setPanelSize,
      setSidebarCollapsed,
      setSidebarWidth,
      sidebarCollapsed,
      sidebarWidths,
      toggleCodeSidebarHidden,
      toggleChatSidebarHidden,
      toggleAgenciesSidebarHidden,
      setHarnessNavigationHidden,
      toggleHarnessNavigationHidden,
      setWorkshopExplorerHidden,
      toggleWorkshopExplorerHidden,
      toggleConsoleListSidebarHidden,
      toggleCoworkChatHidden,
      setCodeSidebarTab,
      toggleCodeSidebarTab,
      showCoworkChangesTab,
      toggleSidebarCollapsed,
    ],
  );

  return <WorkspaceChromeContext.Provider value={value}>{children}</WorkspaceChromeContext.Provider>;
}

export function useWorkspaceChrome(): WorkspaceChromeContextValue {
  const ctx = useContext(WorkspaceChromeContext);
  if (!ctx) throw new Error('useWorkspaceChrome must be used within WorkspaceChromeProvider');
  return ctx;
}
