import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { ProjectSwitcherDropdown } from '@/client/lilka/features/projects/components/ProjectSwitcherDropdown';
import { projectWorkspacePath, resolveProjectsNavTarget, writeProjectLastTab } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { appModeFromPathSegment, appModePath, PROFILE_MENU_SURFACE_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import {
  CONSOLE_NAV_ITEMS,
  type ConsoleNavId,
  consoleSectionPath,
  parseConsoleNavFromParam,
  readStoredConsoleNav,
  writeStoredConsoleNav,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { ElectronProfileMenu } from '@/client/lilka/layouts/ElectronTitlebar/ElectronProfileMenu';

export { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';

import { trpc } from '@/client/lilka/service';

interface ElectronTitlebarProps {
  activeMode: AppMode;
  onNavigate: (mode: AppMode) => void;
  projectTitle?: string | null;
  projectId?: string | null;
  activeTab: ProjectWorkspaceTab;
  consoleNav?: ConsoleNavId;
}

const PROJECT_TABS: Array<{ id: ProjectWorkspaceTab; label: string; icon: IconName }> = [
  { id: 'broker', label: 'Broker', icon: 'Chat' },
  { id: 'code', label: 'Cowork', icon: 'Code' },
  { id: 'harness', label: 'Harness', icon: 'FolderOpen' },
];

const CONSOLE_TABS = CONSOLE_NAV_ITEMS;

const tabStyle: CSSProperties = {
  height: 28,
  padding: '0 10px',
  borderRadius: 6,
  border: '1px solid transparent',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  fontSize: 12,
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

const scrollableCenterNavStyle: CSSProperties = {
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
  maxWidth: 'min(720px, calc(100vw - 320px))',
  flexWrap: 'nowrap',
};

function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  return parts[0] === 'projects' && parts[1] ? parts[1] : null;
}

function activeTabFromPath(pathname: string): ProjectWorkspaceTab {
  const segment = pathname.split('/').filter(Boolean)[2];
  if (segment === 'broker' || segment === 'code' || segment === 'harness') return segment;
  if (segment === 'chat' || segment === 'agencies') return 'broker';
  if (segment === 'workshop') return 'harness';
  if (segment === 'cowork') return 'code';
  if (segment === 'settings' || segment === 'memories' || segment === 'providers' || segment === 'recordings') return 'harness';
  return 'broker';
}

export function ElectronTitlebar({
  activeMode,
  onNavigate,
  projectTitle,
  projectId,
  activeTab,
  consoleNav,
}: ElectronTitlebarProps) {
  const hasProject = Boolean(projectId);
  const isConsole = activeMode === 'console';

  return (
    <div className="lk-electron-titlebar">
      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label="Projeto">
        <ProjectSwitcherDropdown currentProjectId={projectId} currentProjectName={projectTitle} />
      </nav>

      {hasProject && projectId ? (
        <nav className="lk-electron-titlebar__center" aria-label="Superfícies do projeto">
          {PROJECT_TABS.map((tab) => (
            <NavLink
              key={tab.id}
              to={projectWorkspacePath(projectId, tab.id)}
              title={tab.label}
              style={() => ({ ...tabStyle, ...(activeTab === tab.id ? activeTabStyle : {}) })}
              onClick={() => writeProjectLastTab(projectId, tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              <Icon name={tab.icon} size="sm" />
              {tab.label}
            </NavLink>
          ))}
        </nav>
      ) : isConsole && consoleNav ? (
        <nav className="lk-electron-titlebar__center" aria-label="Seções do Console" style={scrollableCenterNavStyle}>
          {CONSOLE_TABS.map((tab) => (
            <NavLink
              key={tab.id}
              to={consoleSectionPath(tab.id)}
              title={tab.label}
              style={() => ({ ...tabStyle, flexShrink: 0, ...(consoleNav === tab.id ? activeTabStyle : {}) })}
              onClick={() => writeStoredConsoleNav(tab.id)}
              aria-current={consoleNav === tab.id ? 'page' : undefined}
            >
              <Icon name={tab.icon} size="sm" />
              {tab.label}
            </NavLink>
          ))}
        </nav>
      ) : null}

      <nav className="lk-electron-titlebar__actions" aria-label="Conta">
        <ElectronProfileMenu onNavigate={onNavigate} />
      </nav>
    </div>
  );
}

export function ElectronTitlebarContainer() {
  const { mode, setMode } = useAppMode();
  const location = useLocation();
  const navigate = useNavigate();
  const routeMode = appModeFromPathSegment(location.pathname.split('/').filter(Boolean)[0]);
  const activeMode = routeMode ?? mode;
  const activeProjectId = useMemo(() => projectIdFromPath(location.pathname), [location.pathname]);
  const activeTab = useMemo(() => activeTabFromPath(location.pathname), [location.pathname]);
  const consoleNav = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return parseConsoleNavFromParam(params.get('nav')) ?? readStoredConsoleNav();
  }, [location.search]);
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery({ id: activeProjectId ?? '' }, { enabled: Boolean(activeProjectId), staleTime: 30_000 });

  const goTo = useCallback(
    (next: AppMode) => {
      setMode(next);
      const path = next === 'projects' ? resolveProjectsNavTarget(location.pathname) : appModePath(next);
      navigate(path);
    },
    [location.pathname, navigate, setMode],
  );

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const match = /^Digit([1-9])$/.exec(event.code);
      if (!match) return;
      const nextMode = PROFILE_MENU_SURFACE_ITEMS[Number(match[1]) - 1]?.id;
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo]);

  return (
    <ElectronTitlebar
      activeMode={activeMode}
      onNavigate={goTo}
      projectTitle={projectQuery.data?.name ?? null}
      projectId={activeProjectId}
      activeTab={activeTab}
      consoleNav={consoleNav}
    />
  );
}
