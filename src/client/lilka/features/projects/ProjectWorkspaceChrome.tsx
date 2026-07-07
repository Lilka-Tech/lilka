import type { CSSProperties } from 'react';
import { NavLink } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { projectWorkspacePath, writeProjectLastTab } from './projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from './types';

const headerStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
  alignItems: 'center',
  gap: 10,
  padding: '8px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  minWidth: 0,
};

const headerSideStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const tabsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 4,
  minWidth: 0,
};

const tabStyle: CSSProperties = {
  height: 32,
  padding: '0 12px',
  borderRadius: 6,
  border: '1px solid transparent',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

const activeTabStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

const PRIMARY_TABS: Array<{ id: ProjectWorkspaceTab; label: string; icon: IconName }> = [
  { id: 'chat', label: 'Chat', icon: 'Chat' },
  { id: 'code', label: 'Cowork', icon: 'Code' },
  { id: 'settings', label: 'Gerenciar', icon: 'Settings' },
  { id: 'harness', label: 'Harness', icon: 'FolderOpen' },
];

export interface ProjectWorkspaceChromeProps {
  projectId: string;
  activeTab: ProjectWorkspaceTab;
  chatSidebarOpen?: boolean;
  onToggleChatSidebar?: () => void;
}

export function ProjectWorkspaceChrome({ projectId, activeTab, chatSidebarOpen, onToggleChatSidebar }: ProjectWorkspaceChromeProps) {
  const { codeSidebarHidden, toggleCodeSidebarHidden, sidebarCollapsed, toggleSidebarCollapsed } = useWorkspaceChrome();

  return (
    <header style={headerStyle}>
      {/* Left column — contextual toggle buttons */}
      <div style={headerSideStyle}>
        {activeTab === 'code' && (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={codeSidebarHidden ? 'Mostrar explorador de arquivos' : 'Ocultar explorador de arquivos'}
            aria-expanded={!codeSidebarHidden}
            onClick={toggleCodeSidebarHidden}
          >
            <Icon name="PanelLeftOpen" size="sm" />
          </Button>
        )}
      </div>

      {/* Center column — navigation tabs */}
      <nav style={tabsStyle} aria-label="Superfícies do projeto">
        {PRIMARY_TABS.map((tab) => (
          <NavLink
            key={tab.id}
            to={projectWorkspacePath(projectId, tab.id)}
            style={({ isActive }) => ({ ...tabStyle, ...(isActive || activeTab === tab.id ? activeTabStyle : {}) })}
            onClick={() => writeProjectLastTab(projectId, tab.id)}
            aria-current={activeTab === tab.id ? 'page' : undefined}
          >
            <Icon name={tab.icon} size="sm" />
            {tab.label}
          </NavLink>
        ))}
      </nav>

      {/* Right column — chat sidebar toggle */}
      <div style={{ ...headerSideStyle, justifyContent: 'flex-end' }}>
        {activeTab === 'chat' && onToggleChatSidebar && (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={chatSidebarOpen ? 'Ocultar conversas' : 'Mostrar conversas'}
            aria-expanded={chatSidebarOpen}
            onClick={onToggleChatSidebar}
          >
            <Icon name="PanelLeftOpen" size="sm" />
          </Button>
        )}
      </div>
    </header>
  );
}
