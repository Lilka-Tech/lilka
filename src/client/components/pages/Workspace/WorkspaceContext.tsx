import type React from 'react';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

type PanelType =
  | 'AGENCY_DASHBOARD'
  | 'SKILLS'
  | 'AGENTS_DASHBOARD'
  | 'CREATE_AGENT'
  | 'AGENCIES_DASHBOARD'
  | 'CREATE_AGENCY'
  | 'AGENCY_DETAIL'
  | 'COMMANDS_DASHBOARD'
  | 'CREATE_COMMAND'
  | 'EDIT_COMMAND'
  | 'AGENT_DETAIL'
  | 'TASKS_DASHBOARD'
  | 'TRIGGERS_DASHBOARD'
  | 'TRIGGER_DETAIL'
  | 'FILE_BROWSER'
  | 'SKILL_DETAIL'
  | 'ONLINE_SKILL_DETAIL';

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
  selectedFilePath: string | null;
  setSelectedFilePath: (path: string | null) => void;
  selectedAgentId: string | null;
  setSelectedAgentId: (id: string | null) => void;
  selectedSkillId: string | null;
  setSelectedSkillId: (id: string | null) => void;
  selectedTriggerId: string | null;
  setSelectedTriggerId: (id: string | null) => void;
  selectedOnlineSkill: { name: string; description?: string; repo: string } | null;
  setSelectedOnlineSkill: (skill: { name: string; description?: string; repo: string } | null) => void;
}

const WorkspaceContext = createContext<WorkspaceContextProps | undefined>(undefined);

export const WorkspaceProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [activePanel, setActivePanel] = useState<PanelType>('AGENTS_DASHBOARD');
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null);
  const [selectedTriggerId, setSelectedTriggerId] = useState<string | null>(null);
  const [selectedOnlineSkill, setSelectedOnlineSkill] = useState<{ name: string; description?: string; repo: string } | null>(null);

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
      selectedFilePath,
      setSelectedFilePath,
      selectedAgentId,
      setSelectedAgentId,
      selectedSkillId,
      setSelectedSkillId,
      selectedTriggerId,
      setSelectedTriggerId,
      selectedOnlineSkill,
      setSelectedOnlineSkill,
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
      selectedFilePath,
      selectedAgentId,
      selectedSkillId,
      selectedTriggerId,
      selectedOnlineSkill,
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
