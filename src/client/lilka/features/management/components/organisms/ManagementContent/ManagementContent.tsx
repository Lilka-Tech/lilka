import type React from 'react';
import {
  AgenciesDashboard,
  AgencyDetailPage,
  AgentDetailPage,
  AgentsDashboard,
  CommandsDashboard,
  CreateAgencyPage,
  CreateAgentPage,
  CreateCommandPage,
  OnlineSkillDetailPage,
  SkillDetailPage,
  SkillsDashboard,
  TasksDashboard,
  TriggerDetailPage,
  TriggersDashboard,
} from '@/client/lilka/features/cowork/components/organisms';
import type { PanelType } from '@/client/lilka/types/panel';
import type { LocalPanel } from '../ManagementNav/ManagementNav';
import { MarketplaceDashboard } from '../MarketplaceDashboard';
import { SettingsPage } from '../SettingsPage/SettingsPage';

export interface ManagementContentProps {
  localPanel: LocalPanel | null;
  workspacePanel: PanelType;
}

const renderPanel = (localPanel: LocalPanel | null, workspacePanel: PanelType): React.ReactNode => {
  // Local-only panels
  if (localPanel === 'MARKETPLACE') return <MarketplaceDashboard />;
  if (localPanel === 'SETTINGS') return <SettingsPage />;

  // Workspace-driven panels
  switch (workspacePanel) {
    // Agents
    case 'AGENTS_DASHBOARD':
      return <AgentsDashboard />;
    case 'CREATE_AGENT':
      return <CreateAgentPage />;
    case 'AGENT_DETAIL':
      return <AgentDetailPage />;

    // Agencies
    case 'AGENCIES_DASHBOARD':
    case 'AGENCY_DASHBOARD':
      return <AgenciesDashboard />;
    case 'CREATE_AGENCY':
      return <CreateAgencyPage />;
    case 'AGENCY_DETAIL':
      return <AgencyDetailPage />;

    // Skills
    case 'SKILLS':
      return <SkillsDashboard />;
    case 'SKILL_DETAIL':
      return <SkillDetailPage />;
    case 'ONLINE_SKILL_DETAIL':
      return <OnlineSkillDetailPage />;

    // Commands
    case 'COMMANDS_DASHBOARD':
      return <CommandsDashboard />;
    case 'CREATE_COMMAND':
    case 'EDIT_COMMAND':
      return <CreateCommandPage />;

    // Triggers
    case 'TRIGGERS_DASHBOARD':
      return <TriggersDashboard />;
    case 'TRIGGER_DETAIL':
      return <TriggerDetailPage />;

    // Tasks
    case 'TASKS_DASHBOARD':
      return <TasksDashboard />;

    // Fallback
    default:
      return <AgentsDashboard />;
  }
};

export const ManagementContent: React.FC<ManagementContentProps> = ({ localPanel, workspacePanel }) => {
  return <div className="h-full overflow-auto bg-bg">{renderPanel(localPanel, workspacePanel)}</div>;
};
