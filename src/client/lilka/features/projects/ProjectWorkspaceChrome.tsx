import type { CSSProperties } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { useActiveRecordingsElsewhere } from './contexts/RecordingSessionsContext';
import { ProjectSyncIndicator } from './components/ProjectSyncIndicator';
import { projectWorkspacePath, writeProjectLastTab } from './projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from './types';

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 16px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  flexWrap: 'wrap',
  minWidth: 0,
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
  borderColor: 'color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

const BASE_TABS: Array<{ id: ProjectWorkspaceTab; label: string; icon: IconName }> = [
  { id: 'chat', label: 'Chat', icon: 'Chat' },
  { id: 'code', label: 'Código', icon: 'Code' },
  { id: 'cowork', label: 'Arquivos', icon: 'Cowork' },
  { id: 'harness', label: 'Harness', icon: 'FolderOpen' },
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
}

export function ProjectWorkspaceChrome({ projectId, projectName, projectEmoji, activeTab, isShared = false }: ProjectWorkspaceChromeProps) {
  const navigate = useNavigate();
  const tabs = isShared ? [...BASE_TABS, ...SHARED_TABS] : BASE_TABS;
  const otherActiveRecordings = useActiveRecordingsElsewhere(projectId);

  return (
    <header style={headerStyle}>
      <Button variant="ghost" size="sm" onClick={() => navigate('/projects')} aria-label="Voltar para lista de projetos">
        <Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} />
        Projetos
      </Button>
      <span style={{ fontSize: 16, lineHeight: 1 }} aria-hidden>
        {projectEmoji || '📁'}
      </span>
      <div style={{ flex: '1 1 180px', minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {projectName}
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{isShared ? 'Projeto compartilhado' : 'Workspace do projeto'}</div>
      </div>
      <ProjectSyncIndicator projectId={projectId} />
      {otherActiveRecordings.length > 0 ? (
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: 'var(--lk-accent)',
            background: 'var(--lk-accent-soft)',
            borderRadius: 999,
            padding: '4px 10px',
            whiteSpace: 'nowrap',
          }}
          title="Gravações continuam em background ao trocar de tela"
        >
          {otherActiveRecordings.length} gravação(ões) ativa(s)
        </span>
      ) : null}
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
    </header>
  );
}
