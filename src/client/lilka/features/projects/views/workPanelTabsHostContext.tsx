import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

export type ReviewAuxiliaryView = 'changes' | 'files' | 'terminal' | 'sidechats' | 'subagents' | 'browser' | 'tasks';

/** Side-panel menu views that own a tab strip in the title band (`changes` has none). */
export type WorkPanelTabsDockView = 'files' | 'terminal' | 'browser' | 'sidechats' | 'subagents';

type WorkPanelTabsHostContextValue = {
  filesHostEl: HTMLDivElement | null;
  terminalHostEl: HTMLDivElement | null;
  browserHostEl: HTMLDivElement | null;
  sidechatsHostEl: HTMLDivElement | null;
  subagentsHostEl: HTMLDivElement | null;
  setFilesHostEl: (node: HTMLDivElement | null) => void;
  setTerminalHostEl: (node: HTMLDivElement | null) => void;
  setBrowserHostEl: (node: HTMLDivElement | null) => void;
  setSidechatsHostEl: (node: HTMLDivElement | null) => void;
  setSubagentsHostEl: (node: HTMLDivElement | null) => void;
};

const WorkPanelTabsHostContext = createContext<WorkPanelTabsHostContextValue | null>(null);

export function WorkPanelTabsHostProvider({ children }: { children: ReactNode }) {
  const [filesHostEl, setFilesHostEl] = useState<HTMLDivElement | null>(null);
  const [terminalHostEl, setTerminalHostEl] = useState<HTMLDivElement | null>(null);
  const [browserHostEl, setBrowserHostEl] = useState<HTMLDivElement | null>(null);
  const [sidechatsHostEl, setSidechatsHostEl] = useState<HTMLDivElement | null>(null);
  const [subagentsHostEl, setSubagentsHostEl] = useState<HTMLDivElement | null>(null);

  const setFilesHost = useCallback((node: HTMLDivElement | null) => setFilesHostEl(node), []);
  const setTerminalHost = useCallback((node: HTMLDivElement | null) => setTerminalHostEl(node), []);
  const setBrowserHost = useCallback((node: HTMLDivElement | null) => setBrowserHostEl(node), []);
  const setSidechatsHost = useCallback((node: HTMLDivElement | null) => setSidechatsHostEl(node), []);
  const setSubagentsHost = useCallback((node: HTMLDivElement | null) => setSubagentsHostEl(node), []);

  const value = useMemo(
    () => ({
      filesHostEl,
      terminalHostEl,
      browserHostEl,
      sidechatsHostEl,
      subagentsHostEl,
      setFilesHostEl: setFilesHost,
      setTerminalHostEl: setTerminalHost,
      setBrowserHostEl: setBrowserHost,
      setSidechatsHostEl: setSidechatsHost,
      setSubagentsHostEl: setSubagentsHost,
    }),
    [
      browserHostEl,
      filesHostEl,
      setBrowserHost,
      setFilesHost,
      setSidechatsHost,
      setSubagentsHost,
      setTerminalHost,
      sidechatsHostEl,
      subagentsHostEl,
      terminalHostEl,
    ],
  );

  return <WorkPanelTabsHostContext.Provider value={value}>{children}</WorkPanelTabsHostContext.Provider>;
}

export function useWorkPanelTabsHost(): WorkPanelTabsHostContextValue | null {
  return useContext(WorkPanelTabsHostContext);
}

export function workPanelTabsHostForView(view: WorkPanelTabsDockView, host: WorkPanelTabsHostContextValue | null): HTMLDivElement | null {
  if (!host) return null;
  switch (view) {
    case 'files':
      return host.filesHostEl;
    case 'terminal':
      return host.terminalHostEl;
    case 'browser':
      return host.browserHostEl;
    case 'sidechats':
      return host.sidechatsHostEl;
    case 'subagents':
      return host.subagentsHostEl;
    default:
      return null;
  }
}

export function auxiliaryViewSupportsDockedTabs(view: ReviewAuxiliaryView): view is WorkPanelTabsDockView {
  return view !== 'changes' && view !== 'tasks';
}
