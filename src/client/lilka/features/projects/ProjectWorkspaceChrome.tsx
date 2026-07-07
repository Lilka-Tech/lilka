import type { CSSProperties } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { isElectron } from '@/client/lilka/lib/electron';
import { projectWorkspacePath, writeProjectLastTab } from './projectWorkspaceStorage';
import { globalRecordingSessionManager } from './state/globalRecordingSessionManager';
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

const projectTitleStyle: CSSProperties = {
  justifySelf: 'center',
  maxWidth: 'min(420px, 42vw)',
  minWidth: 0,
  fontSize: 13,
  fontWeight: 650,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
};

const tabsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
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
  { id: 'code', label: 'Código', icon: 'Code' },
  { id: 'settings', label: 'Configurações', icon: 'Settings' },
];

export interface ProjectWorkspaceChromeProps {
  projectId: string;
  projectName: string;
  activeTab: ProjectWorkspaceTab;
}

export function ProjectWorkspaceChrome({ projectId, projectName, activeTab }: ProjectWorkspaceChromeProps) {
  const navigate = useNavigate();
  const { codeSidebarHidden, toggleCodeSidebarHidden } = useWorkspaceChrome();
  const electron = isElectron();

  return (
    <header style={headerStyle}>
      <div style={headerSideStyle}>
        {activeTab === 'code' ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={codeSidebarHidden ? 'Mostrar explorador de arquivos' : 'Ocultar explorador de arquivos'}
            aria-expanded={!codeSidebarHidden}
            onClick={toggleCodeSidebarHidden}
          >
            <Icon name="Menu" size="sm" />
          </Button>
        ) : null}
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
      </div>

      {!electron ? (
        <h1 style={projectTitleStyle} title={projectName}>
          {projectName}
        </h1>
      ) : (
        <span aria-hidden="true" />
      )}

      <div style={{ ...headerSideStyle, justifyContent: 'flex-end' }}>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => {
            globalRecordingSessionManager.createSession(projectId);
            navigate(projectWorkspacePath(projectId, 'settings'));
          }}
          aria-label="Iniciar gravação"
        >
          <Icon name="Record" size="sm" style={{ color: 'var(--lk-err, #ef4444)' }} />
        </Button>
      </div>
    </header>
  );
}
