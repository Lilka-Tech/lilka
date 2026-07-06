import type { CSSProperties } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ProjectActionsMenu, type ProjectActionsMenuProject } from './components/ProjectActionsMenu';
import { ProjectSyncIndicator } from './components/ProjectSyncIndicator';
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

const projectTitleStyle: CSSProperties = {
  justifySelf: 'center',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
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
  flexWrap: 'wrap',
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

const BASE_TABS: Array<{ id: ProjectWorkspaceTab; label: string; icon: IconName }> = [
  { id: 'chat', label: 'Chat', icon: 'Chat' },
  { id: 'code', label: 'Código', icon: 'Code' },
  { id: 'cowork', label: 'Arquivos', icon: 'Cowork' },
  { id: 'harness', label: 'Harness', icon: 'FolderOpen' },
  { id: 'memories', label: 'Memórias', icon: 'DB' },
  { id: 'recordings', label: 'Gravações', icon: 'PlayO' },
];

const SHARED_TABS: Array<{ id: ProjectWorkspaceTab; label: string; icon: IconName }> = [
  { id: 'providers', label: 'Recursos', icon: 'Sparkles' },
  { id: 'settings', label: 'Configurações', icon: 'Settings' },
];

export interface ProjectWorkspaceChromeProps {
  projectId: string;
  projectName: string;
  projectEmoji?: string | null;
  activeTab: ProjectWorkspaceTab;
  isShared?: boolean;
  /** Full project used by the actions menu (edit / delete). */
  project?: ProjectActionsMenuProject;
}

export function ProjectWorkspaceChrome({ projectId, projectName, projectEmoji, activeTab, isShared = false, project }: ProjectWorkspaceChromeProps) {
  const navigate = useNavigate();
  const { codeSidebarHidden, toggleCodeSidebarHidden } = useWorkspaceChrome();
  const tabs = isShared ? [...BASE_TABS, ...SHARED_TABS] : BASE_TABS;
  const actionsProject: ProjectActionsMenuProject = project ?? { id: projectId, name: projectName, emoji: projectEmoji };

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
        ) : (
          <Button variant="ghost" size="sm" onClick={() => navigate('/projects')} aria-label="Voltar para lista de projetos">
            <Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} />
          </Button>
        )}
        <nav style={tabsStyle} aria-label="Superfícies do projeto">
          {tabs.map((tab) => (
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

      <h1 style={projectTitleStyle} title={projectName}>
        {projectEmoji ? <span aria-hidden="true">{projectEmoji}</span> : null}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{projectName}</span>
      </h1>

      <div style={{ ...headerSideStyle, justifyContent: 'flex-end' }}>
        <ProjectSyncIndicator projectId={projectId} />
        <ProjectActionsMenu project={actionsProject} size="md" onDeleted={() => navigate('/projects')} />
      </div>
    </header>
  );
}
