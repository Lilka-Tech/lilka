import type React from 'react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

export type PanelType =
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
  | 'ONLINE_SKILL_DETAIL'
  | 'USER_PROFILE';

// --- Panel Context (navigation + UI chrome) ---

interface PanelContextProps {
  activePanel: PanelType;
  setActivePanel: (panel: PanelType) => void;
  isLeftSidebarOpen: boolean;
  toggleLeftSidebar: () => void;
  isRightSidebarOpen: boolean;
  toggleRightSidebar: () => void;
  isSettingsOpen: boolean;
  toggleSettings: () => void;
  sidebarInputRef: React.MutableRefObject<((text: string) => void) | null>;
  openSidebarWithPrompt: (text: string) => void;
}

const PanelContext = createContext<PanelContextProps | undefined>(undefined);

// --- Selection Context (entity selections) ---

interface SelectionContextProps {
  selectedAgencyId: string | null;
  setSelectedAgencyId: (id: string | null) => void;
  selectedAgentId: string | null;
  setSelectedAgentId: (id: string | null) => void;
  selectedSkillId: string | null;
  setSelectedSkillId: (id: string | null) => void;
  selectedTriggerId: string | null;
  setSelectedTriggerId: (id: string | null) => void;
  selectedCommandId: string | null;
  setSelectedCommandId: (id: string | null) => void;
  selectedOnlineSkill: { name: string; description?: string; repo: string } | null;
  setSelectedOnlineSkill: (
    skill: { name: string; description?: string; repo: string } | null,
  ) => void;
  selectedFilePath: string | null;
  setSelectedFilePath: (path: string | null) => void;
}

const SelectionContext = createContext<SelectionContextProps | undefined>(undefined);

// --- Combined type for backwards compatibility ---

type WorkspaceContextProps = PanelContextProps & SelectionContextProps;

// --- Provider ---

export const WorkspaceProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Panel state
  const [activePanel, setActivePanel] = useState<PanelType>('FILE_BROWSER');
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const toggleLeftSidebar = useCallback(() => setIsLeftSidebarOpen((prev) => !prev), []);
  const toggleRightSidebar = useCallback(() => setIsRightSidebarOpen((prev) => !prev), []);
  const toggleSettings = useCallback(() => setIsSettingsOpen((prev) => !prev), []);

  const sidebarInputRef = useRef<((text: string) => void) | null>(null);

  const openSidebarWithPrompt = useCallback((text: string) => {
    setIsRightSidebarOpen(true);
    requestAnimationFrame(() => {
      sidebarInputRef.current?.(text);
    });
  }, []);

  // Selection state
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null);
  const [selectedTriggerId, setSelectedTriggerId] = useState<string | null>(null);
  const [selectedCommandId, setSelectedCommandId] = useState<string | null>(null);
  const [selectedOnlineSkill, setSelectedOnlineSkill] = useState<{
    name: string;
    description?: string;
    repo: string;
  } | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);

  const panelValue = useMemo(
    () => ({
      activePanel,
      setActivePanel,
      isLeftSidebarOpen,
      toggleLeftSidebar,
      isRightSidebarOpen,
      toggleRightSidebar,
      isSettingsOpen,
      toggleSettings,
      sidebarInputRef,
      openSidebarWithPrompt,
    }),
    [
      activePanel,
      isLeftSidebarOpen,
      isRightSidebarOpen,
      isSettingsOpen,
      toggleLeftSidebar,
      toggleRightSidebar,
      toggleSettings,
      openSidebarWithPrompt,
    ],
  );

  const selectionValue = useMemo(
    () => ({
      selectedAgencyId,
      setSelectedAgencyId,
      selectedAgentId,
      setSelectedAgentId,
      selectedSkillId,
      setSelectedSkillId,
      selectedTriggerId,
      setSelectedTriggerId,
      selectedCommandId,
      setSelectedCommandId,
      selectedOnlineSkill,
      setSelectedOnlineSkill,
      selectedFilePath,
      setSelectedFilePath,
    }),
    [
      selectedAgencyId,
      selectedAgentId,
      selectedSkillId,
      selectedTriggerId,
      selectedCommandId,
      selectedOnlineSkill,
      selectedFilePath,
    ],
  );

  return (
    <PanelContext.Provider value={panelValue}>
      <SelectionContext.Provider value={selectionValue}>{children}</SelectionContext.Provider>
    </PanelContext.Provider>
  );
};

// --- Focused hooks ---

export const usePanel = (): PanelContextProps => {
  const context = useContext(PanelContext);
  if (!context) throw new Error('usePanel must be used within WorkspaceProvider');
  return context;
};

export const useSelection = (): SelectionContextProps => {
  const context = useContext(SelectionContext);
  if (!context) throw new Error('useSelection must be used within WorkspaceProvider');
  return context;
};

// --- Backwards-compatible combined hook ---

export const useWorkspace = (): WorkspaceContextProps => {
  const panel = usePanel();
  const selection = useSelection();
  return { ...panel, ...selection };
};
