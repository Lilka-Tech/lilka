import type React from 'react';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

type PanelType =
  | 'CODE_EDITOR'
  | 'AGENCY_DASHBOARD'
  | 'SETTINGS'
  | 'HISTORY'
  | 'SKILLS'
  | 'DOWNLOADS'
  | 'AGENTS_DASHBOARD'
  | 'CREATE_AGENT'
  | 'AGENCIES_DASHBOARD'
  | 'CREATE_AGENCY'
  | 'AGENCY_DETAIL'
  | 'COMMANDS_DASHBOARD'
  | 'CREATE_COMMAND'
  | 'EDIT_COMMAND';

interface WorkspaceContextProps {
  activePanel: PanelType;
  setActivePanel: (panel: PanelType) => void;
  selectedAgencyId: string | null;
  setSelectedAgencyId: (id: string | null) => void;
  isLeftSidebarOpen: boolean;
  toggleLeftSidebar: () => void;
  isRightSidebarOpen: boolean;
  toggleRightSidebar: () => void;
  isSettingsOpen: boolean;
  toggleSettings: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextProps | undefined>(undefined);

export const WorkspaceProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [activePanel, setActivePanel] = useState<PanelType>('CODE_EDITOR');
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const toggleLeftSidebar = useCallback(() => setIsLeftSidebarOpen((prev) => !prev), []);
  const toggleRightSidebar = useCallback(() => setIsRightSidebarOpen((prev) => !prev), []);
  const toggleSettings = useCallback(() => setIsSettingsOpen((prev) => !prev), []);

  const value = useMemo(
    () => ({
      activePanel,
      setActivePanel,
      selectedAgencyId,
      setSelectedAgencyId,
      isLeftSidebarOpen,
      toggleLeftSidebar,
      isRightSidebarOpen,
      toggleRightSidebar,
      isSettingsOpen,
      toggleSettings,
    }),
    [
      activePanel,
      selectedAgencyId,
      isLeftSidebarOpen,
      isRightSidebarOpen,
      isSettingsOpen,
      toggleLeftSidebar,
      toggleRightSidebar,
      toggleSettings,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export const useWorkspace = () => {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspace must be used within WorkspaceProvider');
  }
  return context;
};
