import type React from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon/Icon';
import { cn } from '@/client/lilka/lib/utils';
import type { PanelType } from '../../../../cowork/components/pages/Workspace/WorkspaceContext';

export type ManagementSection =
  | 'agents'
  | 'agencies'
  | 'skills'
  | 'commands'
  | 'triggers'
  | 'tasks'
  | 'marketplace'
  | 'settings';

export type LocalPanel = 'MARKETPLACE' | 'SETTINGS';

export interface ManagementNavItem {
  id: ManagementSection;
  label: string;
  icon: IconName;
  panel: PanelType | LocalPanel;
}

export const MANAGEMENT_NAV_ITEMS: ManagementNavItem[] = [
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
export const PANEL_TO_SECTION: Record<string, ManagementSection> = {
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

export function isLocalPanel(panel: string): panel is LocalPanel {
  return panel === 'MARKETPLACE' || panel === 'SETTINGS';
}

export interface ManagementNavProps {
  activeSection: ManagementSection | undefined;
  onSelect: (item: ManagementNavItem) => void;
}

export const ManagementNav: React.FC<ManagementNavProps> = ({ activeSection, onSelect }) => {
  return (
    <nav className="flex w-[180px] flex-shrink-0 flex-col gap-0 border-r border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] py-[var(--spacing-3)]">
      <div className="px-[var(--spacing-3)] py-[var(--spacing-2)] pl-4 text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--on-surface-variant)] opacity-60">
        Management
      </div>
      {MANAGEMENT_NAV_ITEMS.map((item) => {
        const isActive = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={cn(
              'flex w-full cursor-pointer items-center gap-[var(--spacing-2)] rounded-none border-0 border-l-2 border-transparent bg-transparent py-[5px] pl-[14px] pr-[var(--spacing-3)] text-left font-sans text-xs text-[var(--on-surface-variant)] transition-[background-color,color,border-color] duration-[var(--transition-fast)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
              isActive &&
                'border-l-[var(--on-surface)] bg-[var(--surface-container)] text-[var(--on-surface)]',
            )}
            onClick={() => onSelect(item)}
          >
            <Icon name={item.icon} size={16} />
            {item.label}
          </button>
        );
      })}
    </nav>
  );
};
