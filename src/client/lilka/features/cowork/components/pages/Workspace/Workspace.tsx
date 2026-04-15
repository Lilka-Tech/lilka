import type React from 'react';
import { useEffect, useState } from 'react';
import { useEntityChangePolling } from '../../../hooks/useEntityChangePolling';
import { AgenciesDashboard } from '../../organisms/AgenciesDashboard/AgenciesDashboard';
import { AgencyDetailPage } from '../../organisms/AgencyDetail/AgencyDetailPage';
import { AgentDetailPage } from '../../organisms/AgentDetail/AgentDetailPage';
import { AgentsDashboard } from '../../organisms/AgentsDashboard/AgentsDashboard';
import { AgentHistorySidebar } from '../../organisms/ChatThread/AgentHistorySidebar';
import { CommandPaletteOverlay } from '../../organisms/CommandPalette/CommandPaletteOverlay';
import { CommandsDashboard } from '../../organisms/CommandsDashboard/CommandsDashboard';
import { CreateAgencyPage } from '../../organisms/CreateAgency/CreateAgencyPage';
import { CreateAgentPage } from '../../organisms/CreateAgent/CreateAgentPage';
import { CreateCommandPage } from '../../organisms/CreateCommand/CreateCommandPage';
import { FileBrowser } from '../../organisms/FileBrowser/FileBrowser';
import { FileExplorerSidebar } from '../../organisms/FileTree/FileExplorerSidebar';
import { QuickViewModal } from '../../organisms/QuickView/QuickViewModal';
import { SettingsBalloon } from '../../organisms/SettingsBalloon/SettingsBalloon';
import { OnlineSkillDetailPage } from '../../organisms/SkillsDashboard/OnlineSkillDetailPage';
import { SkillDetailPage } from '../../organisms/SkillsDashboard/SkillDetailPage';
import { SkillsDashboard } from '../../organisms/SkillsDashboard/SkillsDashboard';
import { TasksDashboard } from '../../organisms/TasksDashboard/TasksDashboard';
import { TriggerDetailPage } from '../../organisms/TriggersDashboard/TriggerDetailPage';
import { TriggersDashboard } from '../../organisms/TriggersDashboard/TriggersDashboard';
import { UserProfilePage } from '../../organisms/UserProfilePage/UserProfilePage';
import { MainLayout } from '../../templates/MainLayout/MainLayout';
import { resolveWorkspacePanel } from './panel-registry';
import { usePanel, WorkspaceProvider } from './WorkspaceContext';

export const WorkspaceContent: React.FC = () => {
  useEntityChangePolling();

  const [isCmdOpen, setIsCmdOpen] = useState(false);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const { activePanel, isSettingsOpen, toggleSettings } = usePanel();
  const panelName = resolveWorkspacePanel(activePanel);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === 'k') {
        e.preventDefault();
        setIsCmdOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setIsCmdOpen(false);
        setIsQuickViewOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <MainLayout
      leftSidebar={<FileExplorerSidebar />}
      centerWorkspace={
        {
          AgenciesDashboard: <AgenciesDashboard />,
          SkillsDashboard: <SkillsDashboard />,
          AgentsDashboard: <AgentsDashboard />,
          CreateAgentPage: <CreateAgentPage />,
          CreateAgencyPage: <CreateAgencyPage />,
          AgencyDetailPage: <AgencyDetailPage />,
          CommandsDashboard: <CommandsDashboard />,
          CreateCommandPage: <CreateCommandPage />,
          AgentDetailPage: <AgentDetailPage />,
          TasksDashboard: <TasksDashboard />,
          TriggersDashboard: <TriggersDashboard />,
          TriggerDetailPage: <TriggerDetailPage />,
          FileBrowser: <FileBrowser />,
          SkillDetailPage: <SkillDetailPage />,
          OnlineSkillDetailPage: <OnlineSkillDetailPage />,
          UserProfilePage: <UserProfilePage />,
        }[panelName] ?? <AgentsDashboard />
      }
      rightSidebar={<AgentHistorySidebar />}
      overlays={
        <>
          <CommandPaletteOverlay isOpen={isCmdOpen} onClose={() => setIsCmdOpen(false)} />
          <QuickViewModal
            isOpen={isQuickViewOpen}
            fileName="System Architecture.pdf"
            onClose={() => setIsQuickViewOpen(false)}
          />
          <SettingsBalloon isOpen={isSettingsOpen} onClose={toggleSettings} />
        </>
      }
    />
  );
};

// WorkspaceProvider is now elevated to App.tsx for state persistence across mode switches.
// Use WorkspaceContent directly via CoworkView.tsx.
