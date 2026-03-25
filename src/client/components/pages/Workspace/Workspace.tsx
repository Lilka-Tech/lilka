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
import { CodeEditorArea } from '../../organisms/EditorPane/CodeEditorArea';
import { FileExplorerSidebar } from '../../organisms/FileTree/FileExplorerSidebar';
import { HistoryPanel } from '../../organisms/HistoryPanel/HistoryPanel';
import { QuickViewModal } from '../../organisms/QuickView/QuickViewModal';
import { SettingsBalloon } from '../../organisms/SettingsBalloon/SettingsBalloon';
import { SettingsPanel } from '../../organisms/SettingsPanel/SettingsPanel';
import { SkillsDashboard } from '../../organisms/SkillsDashboard/SkillsDashboard';
import { TasksDashboard } from '../../organisms/TasksDashboard/TasksDashboard';
import { MainLayout } from '../../templates/MainLayout/MainLayout';
import { useWorkspace, WorkspaceProvider } from './WorkspaceContext';

// If this were executing TRPC queries:
// const { data: commands } = trpc.commands.list.useQuery();

export const WorkspaceContent: React.FC = () => {
  const [isCmdOpen, setIsCmdOpen] = useState(false);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const { activePanel, isLeftSidebarOpen, isRightSidebarOpen, isSettingsOpen, toggleSettings } =
    useWorkspace();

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
      leftSidebar={isLeftSidebarOpen ? <FileExplorerSidebar /> : null}
      centerWorkspace={
        activePanel === 'AGENCY_DASHBOARD' || activePanel === 'AGENCIES_DASHBOARD' ? (
          <AgenciesDashboard />
        ) : activePanel === 'CODE_EDITOR' ? (
          <CodeEditorArea codeString="export const app = 'Lilka Desktop';\n\n// Try pressing CMD+K or navigating the sidebar" />
        ) : activePanel === 'SETTINGS' ? (
          <SettingsPanel />
        ) : activePanel === 'HISTORY' ? (
          <HistoryPanel />
        ) : activePanel === 'SKILLS' ? (
          <SkillsDashboard />
        ) : activePanel === 'DOWNLOADS' ? (
          <div style={{ padding: '24px', color: 'var(--on-surface-variant)' }}>
            Nenhum download recente.
          </div>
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
        ) : null
      }
      rightSidebar={isRightSidebarOpen ? <AgentHistorySidebar /> : null}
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
