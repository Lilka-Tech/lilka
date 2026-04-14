import { useState } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon/Icon';
import { AgenciesDashboard } from '../cowork/components/organisms/AgenciesDashboard/AgenciesDashboard';
import { AgencyDetailPage } from '../cowork/components/organisms/AgencyDetail/AgencyDetailPage';
import { AgentDetailPage } from '../cowork/components/organisms/AgentDetail/AgentDetailPage';
import { AgentsDashboard } from '../cowork/components/organisms/AgentsDashboard/AgentsDashboard';
import { CommandsDashboard } from '../cowork/components/organisms/CommandsDashboard/CommandsDashboard';
import { CreateAgencyPage } from '../cowork/components/organisms/CreateAgency/CreateAgencyPage';
import { CreateAgentPage } from '../cowork/components/organisms/CreateAgent/CreateAgentPage';
import { CreateCommandPage } from '../cowork/components/organisms/CreateCommand/CreateCommandPage';
import { OnlineSkillDetailPage } from '../cowork/components/organisms/SkillsDashboard/OnlineSkillDetailPage';
import { SkillDetailPage } from '../cowork/components/organisms/SkillsDashboard/SkillDetailPage';
import { SkillsDashboard } from '../cowork/components/organisms/SkillsDashboard/SkillsDashboard';
import { TasksDashboard } from '../cowork/components/organisms/TasksDashboard/TasksDashboard';
import { TriggerDetailPage } from '../cowork/components/organisms/TriggersDashboard/TriggerDetailPage';
import { TriggersDashboard } from '../cowork/components/organisms/TriggersDashboard/TriggersDashboard';
import { type PanelType, usePanel } from '../cowork/components/pages/Workspace/WorkspaceContext';
import { MarketplaceDashboard } from './MarketplaceDashboard';
import { SettingsPage } from './SettingsPage';
import './ManagementView.css';

// Navigation items shown in the sidebar
type ManagementSection =
  | 'agents'
  | 'agencies'
  | 'skills'
  | 'commands'
  | 'triggers'
  | 'tasks'
  | 'marketplace'
  | 'settings';

interface NavItem {
  id: ManagementSection;
  label: string;
  icon: IconName;
  panel: PanelType | 'MARKETPLACE' | 'SETTINGS';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'agents', label: 'Agents', icon: 'bot', panel: 'AGENTS_DASHBOARD' },
  { id: 'agencies', label: 'Agencies', icon: 'building', panel: 'AGENCIES_DASHBOARD' },
  { id: 'skills', label: 'Skills', icon: 'zap', panel: 'SKILLS' },
  { id: 'commands', label: 'Commands', icon: 'command', panel: 'COMMANDS_DASHBOARD' },
  { id: 'triggers', label: 'Triggers', icon: 'clock', panel: 'TRIGGERS_DASHBOARD' },
  { id: 'tasks', label: 'Tasks', icon: 'clipboard-list', panel: 'TASKS_DASHBOARD' },
  { id: 'marketplace', label: 'Marketplace', icon: 'store', panel: 'MARKETPLACE' },
  { id: 'settings', label: 'Settings', icon: 'gear', panel: 'SETTINGS' },
];

// Map workspace panel types back to their parent nav section for highlighting
const PANEL_TO_SECTION: Record<string, ManagementSection> = {
  AGENTS_DASHBOARD: 'agents',
  CREATE_AGENT: 'agents',
  AGENT_DETAIL: 'agents',
  AGENCIES_DASHBOARD: 'agencies',
  AGENCY_DASHBOARD: 'agencies',
  CREATE_AGENCY: 'agencies',
  AGENCY_DETAIL: 'agencies',
  SKILLS: 'skills',
  SKILL_DETAIL: 'skills',
  ONLINE_SKILL_DETAIL: 'skills',
  COMMANDS_DASHBOARD: 'commands',
  CREATE_COMMAND: 'commands',
  EDIT_COMMAND: 'commands',
  TRIGGERS_DASHBOARD: 'triggers',
  TRIGGER_DETAIL: 'triggers',
  TASKS_DASHBOARD: 'tasks',
};

// Local-only panels not in WorkspaceContext
type LocalPanel = 'MARKETPLACE' | 'SETTINGS';

function isLocalPanel(panel: string): panel is LocalPanel {
  return panel === 'MARKETPLACE' || panel === 'SETTINGS';
}

export default function ManagementView() {
  const { activePanel, setActivePanel } = usePanel();
  const [localPanel, setLocalPanel] = useState<LocalPanel | null>(null);

  // Determine which section is active (for nav highlighting)
  const activeSection: ManagementSection | undefined = PANEL_TO_SECTION[activePanel] ?? undefined;

  const handleNavClick = (item: NavItem) => {
    if (isLocalPanel(item.panel)) {
      setLocalPanel(item.panel);
    } else {
      setLocalPanel(null);
      setActivePanel(item.panel as PanelType);
    }
  };

  // Determine what to render
  const currentSection = localPanel
    ? localPanel === 'MARKETPLACE'
      ? 'marketplace'
      : 'settings'
    : activeSection;

  return (
    <div className="management-view">
      <nav className="management-view__sidebar">
        <div className="management-view__nav-label">Management</div>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            className={`management-view__nav-item ${currentSection === item.id ? 'management-view__nav-item--active' : ''}`}
            onClick={() => handleNavClick(item)}
          >
            <Icon name={item.icon} size={16} />
            {item.label}
          </button>
        ))}
      </nav>
      <div className="management-view__content">
        <ManagementContent localPanel={localPanel} workspacePanel={activePanel} />
      </div>
    </div>
  );
}

// Renders the correct component based on current panel state
function ManagementContent({
  localPanel,
  workspacePanel,
}: {
  localPanel: LocalPanel | null;
  workspacePanel: PanelType;
}) {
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
}
