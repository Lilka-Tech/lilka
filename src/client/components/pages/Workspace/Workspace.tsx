import type React from 'react';
import { useEffect, useState } from 'react';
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
import { MainLayout } from '../../templates/MainLayout/MainLayout';
import { useWorkspace, WorkspaceProvider } from './WorkspaceContext';

export const WorkspaceContent: React.FC = () => {
  const [isCmdOpen, setIsCmdOpen] = useState(false);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const { activePanel, isSettingsOpen, toggleSettings } = useWorkspace();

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
        activePanel === 'AGENCY_DASHBOARD' || activePanel === 'AGENCIES_DASHBOARD' ? (
          <AgenciesDashboard />
        ) : activePanel === 'SKILLS' ? (
          <SkillsDashboard />
        ) : activePanel === 'AGENTS_DASHBOARD' ? (
          <AgentsDashboard />
        ) : activePanel === 'CREATE_AGENT' ? (
          <CreateAgentPage />
        ) : activePanel === 'CREATE_AGENCY' ? (
          <CreateAgencyPage />
        ) : activePanel === 'AGENCY_DETAIL' ? (
          <AgencyDetailPage />
        ) : activePanel === 'COMMANDS_DASHBOARD' ? (
          <CommandsDashboard />
        ) : activePanel === 'CREATE_COMMAND' || activePanel === 'EDIT_COMMAND' ? (
          <CreateCommandPage />
        ) : activePanel === 'AGENT_DETAIL' ? (
          <AgentDetailPage />
        ) : activePanel === 'TASKS_DASHBOARD' ? (
          <TasksDashboard />
        ) : activePanel === 'TRIGGERS_DASHBOARD' ? (
          <TriggersDashboard />
        ) : activePanel === 'TRIGGER_DETAIL' ? (
          <TriggerDetailPage />
        ) : activePanel === 'FILE_BROWSER' ? (
          <FileBrowser />
        ) : activePanel === 'SKILL_DETAIL' ? (
          <SkillDetailPage />
        ) : activePanel === 'ONLINE_SKILL_DETAIL' ? (
          <OnlineSkillDetailPage />
        ) : (
          <AgentsDashboard />
        )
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

export const Workspace: React.FC = () => {
  return (
    <WorkspaceProvider>
      <WorkspaceContent />
    </WorkspaceProvider>
  );
};
