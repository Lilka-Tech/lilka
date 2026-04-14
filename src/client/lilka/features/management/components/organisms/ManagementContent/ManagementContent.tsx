import type React from 'react';
import { AgenciesDashboard } from '../../../../cowork/components/organisms/AgenciesDashboard/AgenciesDashboard';
import { AgencyDetailPage } from '../../../../cowork/components/organisms/AgencyDetail/AgencyDetailPage';
import { AgentDetailPage } from '../../../../cowork/components/organisms/AgentDetail/AgentDetailPage';
import { AgentsDashboard } from '../../../../cowork/components/organisms/AgentsDashboard/AgentsDashboard';
import { CommandsDashboard } from '../../../../cowork/components/organisms/CommandsDashboard/CommandsDashboard';
import { CreateAgencyPage } from '../../../../cowork/components/organisms/CreateAgency/CreateAgencyPage';
import { CreateAgentPage } from '../../../../cowork/components/organisms/CreateAgent/CreateAgentPage';
import { CreateCommandPage } from '../../../../cowork/components/organisms/CreateCommand/CreateCommandPage';
import { OnlineSkillDetailPage } from '../../../../cowork/components/organisms/SkillsDashboard/OnlineSkillDetailPage';
import { SkillDetailPage } from '../../../../cowork/components/organisms/SkillsDashboard/SkillDetailPage';
import { SkillsDashboard } from '../../../../cowork/components/organisms/SkillsDashboard/SkillsDashboard';
import { TasksDashboard } from '../../../../cowork/components/organisms/TasksDashboard/TasksDashboard';
import { TriggerDetailPage } from '../../../../cowork/components/organisms/TriggersDashboard/TriggerDetailPage';
import { TriggersDashboard } from '../../../../cowork/components/organisms/TriggersDashboard/TriggersDashboard';
import type { PanelType } from '../../../../cowork/components/pages/Workspace/WorkspaceContext';
import { MarketplaceDashboard } from '../MarketplaceDashboard/MarketplaceDashboard';
import { SettingsPage } from '../SettingsPage/SettingsPage';
import type { LocalPanel } from '../ManagementNav/ManagementNav';

export interface ManagementContentProps {
  localPanel: LocalPanel | null;
  workspacePanel: PanelType;
}

export const ManagementContent: React.FC<ManagementContentProps> = ({
  localPanel,
  workspacePanel,
}) => {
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
