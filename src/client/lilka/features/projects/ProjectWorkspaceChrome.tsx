import type { CSSProperties } from 'react';
import { NavLink } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { isElectron } from '@/client/lilka/lib/electron';
import { ProjectSwitcherDropdown } from './components/ProjectSwitcherDropdown';
import { useActiveProject } from './contexts/ActiveProjectContext';
import { PROJECT_SCOPE_LABEL, projectWorkspaceHeading, projectWorkspaceTabLabel } from './projectWorkspacePresentation';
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

const scopeChipStyle: CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  padding: '2px 7px',
  borderRadius: 999,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 35%, var(--lk-border))',
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  flexShrink: 0,
};

const contextStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 1,
  minWidth: 0,
};

const contextTitleStyle: CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const contextMetaStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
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
}

export function ProjectWorkspaceChrome({ projectId, activeTab }: ProjectWorkspaceChromeProps) {
  const { codeSidebarHidden, toggleCodeSidebarHidden } = useWorkspaceChrome();
  const { project } = useActiveProject();
  const projectName = project?.name ?? 'Projeto';
  const showInlineSwitcher = !isElectron();

  return (
    <header style={headerStyle}>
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
        {showInlineSwitcher ? (
          <ProjectSwitcherDropdown currentProjectId={projectId} currentProjectName={projectName} />
        ) : (
          <div style={{ ...headerSideStyle, minWidth: 0 }}>
            <span style={scopeChipStyle}>{PROJECT_SCOPE_LABEL}</span>
            <div style={contextStyle}>
              <span style={contextTitleStyle}>{projectWorkspaceTabLabel(activeTab)}</span>
              <span style={contextMetaStyle}>{projectName}</span>
            </div>
          </div>
        )}
        {showInlineSwitcher ? (
          <span style={scopeChipStyle} title="Escopo do workspace atual">
            {PROJECT_SCOPE_LABEL}
          </span>
        ) : null}
      </div>

      <nav style={tabsStyle} aria-label="Superfícies do projeto">
        {PRIMARY_TABS.map((tab) => (
          <NavLink
            key={tab.id}
            to={projectWorkspacePath(projectId, tab.id)}
            title={`${tab.label} · ${PROJECT_SCOPE_LABEL}`}
            style={({ isActive }) => ({ ...tabStyle, ...(isActive || activeTab === tab.id ? activeTabStyle : {}) })}
            onClick={() => writeProjectLastTab(projectId, tab.id)}
            aria-current={activeTab === tab.id ? 'page' : undefined}
          >
            <Icon name={tab.icon} size="sm" />
            {tab.label}
          </NavLink>
        ))}
      </nav>

      <div style={{ ...headerSideStyle, justifyContent: 'flex-end' }}>
        {showInlineSwitcher ? (
          <div style={{ ...contextStyle, textAlign: 'right' }} aria-hidden="true">
            <span style={contextTitleStyle}>{projectWorkspaceTabLabel(activeTab)}</span>
            <span style={contextMetaStyle}>{projectWorkspaceHeading(activeTab)}</span>
          </div>
        ) : null}
      </div>
    </header>
  );
}
