import { useState } from 'react';
import { AgentsDashboard } from '../cowork/components/organisms/AgentsDashboard/AgentsDashboard';
import { AgenciesDashboard } from '../cowork/components/organisms/AgenciesDashboard/AgenciesDashboard';
import { SkillsDashboard } from '../cowork/components/organisms/SkillsDashboard/SkillsDashboard';
import { CommandsDashboard } from '../cowork/components/organisms/CommandsDashboard/CommandsDashboard';
import { TriggersDashboard } from '../cowork/components/organisms/TriggersDashboard/TriggersDashboard';
import './ManagementView.css';

type ManagementPanel = 'agents' | 'agencies' | 'skills' | 'commands' | 'triggers';

interface NavItem {
  id: ManagementPanel;
  label: string;
  icon: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'agents', label: 'Agents', icon: '🤖' },
  { id: 'agencies', label: 'Agencies', icon: '🏢' },
  { id: 'skills', label: 'Skills', icon: '⚡' },
  { id: 'commands', label: 'Commands', icon: '⌘' },
  { id: 'triggers', label: 'Triggers', icon: '⏰' },
];

const PANEL_COMPONENTS: Record<ManagementPanel, React.FC> = {
  agents: AgentsDashboard,
  agencies: AgenciesDashboard,
  skills: SkillsDashboard,
  commands: CommandsDashboard,
  triggers: TriggersDashboard,
};

export default function ManagementView() {
  const [activePanel, setActivePanel] = useState<ManagementPanel>('agents');
  const ActiveComponent = PANEL_COMPONENTS[activePanel];

  return (
    <div className="management-view">
      <nav className="management-view__sidebar">
        <div className="management-view__nav-label">Management</div>
        {NAV_ITEMS.map(item => (
          <button
            key={item.id}
            className={`management-view__nav-item ${activePanel === item.id ? 'management-view__nav-item--active' : ''}`}
            onClick={() => setActivePanel(item.id)}
          >
            <span>{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>
      <div className="management-view__content">
        <ActiveComponent />
      </div>
    </div>
  );
}
