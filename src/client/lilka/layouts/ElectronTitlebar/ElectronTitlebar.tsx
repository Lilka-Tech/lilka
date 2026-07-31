import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ProjectSwitcherDropdown } from '@/client/lilka/features/projects/components/ProjectSwitcherDropdown';
import { projectWorkspacePath, resolveProjectsNavTarget, writeProjectLastTab } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { type AppModeNavItem, appModeFromPathSegment, appModePath, ELECTRON_TITLEBAR_ACTION_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import {
  CONSOLE_NAV_ITEMS,
  type ConsoleNavId,
  consoleSectionPath,
  parseConsoleNavFromParam,
  readStoredConsoleNav,
  writeStoredConsoleNav,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { ElectronProfileMenu } from '@/client/lilka/layouts/ElectronTitlebar/ElectronProfileMenu';

export const OPEN_RECORDING_MODAL_EVENT = 'lilka:open-recording-modal';

import { trpc } from '@/client/lilka/service';

type WorkshopTab = 'agents' | 'agencies' | 'commands';

interface ElectronTitlebarProps {
  activeMode: AppMode;
  onNavigate: (mode: AppMode) => void;
  projectTitle?: string | null;
  projectId?: string | null;
  activeTab: ProjectWorkspaceTab;
  workshopTab?: WorkshopTab;
  consoleNav?: ConsoleNavId;
}

const PROJECT_TABS: Array<{ id: ProjectWorkspaceTab; label: string; icon: IconName }> = [
  { id: 'chat', label: 'Chat', icon: 'Chat' },
  { id: 'code', label: 'Cowork', icon: 'Code' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
  { id: 'harness', label: 'Harness', icon: 'FolderOpen' },
];

const WORKSHOP_TABS: Array<{ id: WorkshopTab; label: string; icon: IconName }> = [
  { id: 'agents', label: 'Agentes', icon: 'Agents' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
  { id: 'commands', label: 'Comandos', icon: 'Terminal' },
];

const CONSOLE_LIST_NAV_IDS = new Set<ConsoleNavId>(['skills', 'mcp', 'acp']);
const CONSOLE_TABS = CONSOLE_NAV_ITEMS;

function consoleNavHasListSidebar(nav: ConsoleNavId): boolean {
  return CONSOLE_LIST_NAV_IDS.has(nav);
}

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
  if (segment === 'chat' || segment === 'code' || segment === 'agencies' || segment === 'harness') return segment;
  if (segment === 'cowork') return 'code';
  if (segment === 'settings' || segment === 'memories' || segment === 'providers' || segment === 'recordings') return 'harness';
  return 'chat';
}

function workshopTabFromPath(pathname: string): WorkshopTab {
  const segment = pathname.split('/').filter(Boolean)[1];
  if (segment === 'agencies') return 'agencies';
  if (segment === 'commands') return 'commands';
  return 'agents';
}

function TitlebarActionButton({ item, active, onNavigate }: { item: AppModeNavItem; active: boolean; onNavigate: (mode: AppMode) => void }) {
  return (
    <Tooltip label={item.label}>
      <button
        className="lk-electron-titlebar__item"
        type="button"
        aria-label={item.label}
        aria-pressed={active}
        aria-current={active ? 'page' : undefined}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onNavigate(item.id)}
      >
        <span className="lk-electron-titlebar__icon-wrap">
          <Icon name={item.icon} size="sm" style={{ width: 14, height: 14 }} />
        </span>
      </button>
    </Tooltip>
  );
}

function TitlebarToggle({ label, pressed, icon, onToggle }: { label: string; pressed: boolean; icon: IconName; onToggle: () => void }) {
  return (
    <Tooltip label={label}>
      <button
        className="lk-electron-titlebar__item"
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onToggle}
      >
        <span className="lk-electron-titlebar__icon-wrap">
          <Icon name={icon} size="sm" style={{ width: 14, height: 14 }} />
        </span>
      </button>
    </Tooltip>
  );
}

function TitlebarToggles({
  activeTab,
  isWorkshop,
  isConsole,
  consoleNav,
}: {
  activeTab: ProjectWorkspaceTab;
  isWorkshop?: boolean;
  isConsole?: boolean;
  consoleNav?: ConsoleNavId;
}) {
  const {
    codeSidebarHidden,
    toggleCodeSidebarHidden,
    chatSidebarHidden,
    toggleChatSidebarHidden,
    agenciesSidebarHidden,
    toggleAgenciesSidebarHidden,
    workshopSidebarHidden,
    toggleWorkshopSidebarHidden,
    consoleListSidebarHidden,
    toggleConsoleListSidebarHidden,
    coworkChatHidden,
    toggleCoworkChatHidden,
  } = useWorkspaceChrome();

  if (isConsole && consoleNav && consoleNavHasListSidebar(consoleNav)) {
    return (
      <TitlebarToggle
        label={consoleListSidebarHidden ? 'Show Console list' : 'Hide Console list'}
        pressed={!consoleListSidebarHidden}
        icon={consoleListSidebarHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
        onToggle={toggleConsoleListSidebarHidden}
      />
    );
  }

  if (isWorkshop) {
    return (
      <TitlebarToggle
        label={workshopSidebarHidden ? 'Mostrar lista do Workshop' : 'Ocultar lista do Workshop'}
        pressed={!workshopSidebarHidden}
        icon={workshopSidebarHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
        onToggle={toggleWorkshopSidebarHidden}
      />
    );
  }

  if (activeTab === 'chat') {
    return (
      <TitlebarToggle
        label={chatSidebarHidden ? 'Mostrar lista de conversas' : 'Ocultar lista de conversas'}
        pressed={!chatSidebarHidden}
        icon={chatSidebarHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
        onToggle={toggleChatSidebarHidden}
      />
    );
  }

  if (activeTab === 'agencies') {
    return (
      <TitlebarToggle
        label={agenciesSidebarHidden ? 'Mostrar lista de agências' : 'Ocultar lista de agências'}
        pressed={!agenciesSidebarHidden}
        icon={agenciesSidebarHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
        onToggle={toggleAgenciesSidebarHidden}
      />
    );
  }

  if (activeTab === 'code') {
    return (
      <>
        <TitlebarToggle
          label={codeSidebarHidden ? 'Mostrar explorador de arquivos' : 'Ocultar explorador de arquivos'}
          pressed={!codeSidebarHidden}
          icon={codeSidebarHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
          onToggle={toggleCodeSidebarHidden}
        />
        <TitlebarToggle
          label={coworkChatHidden ? 'Mostrar chat do Cowork' : 'Ocultar chat do Cowork'}
          pressed={!coworkChatHidden}
          icon={coworkChatHidden ? 'PanelRightOpen' : 'PanelRightClose'}
          onToggle={toggleCoworkChatHidden}
        />
      </>
    );
  }

  return null;
}

export function ElectronTitlebar({ activeMode, onNavigate, projectTitle, projectId, activeTab, workshopTab, consoleNav }: ElectronTitlebarProps) {
  const hasProject = Boolean(projectId);
  const isWorkshop = activeMode === 'workshop';
  const isConsole = activeMode === 'console';

  return (
    <div className="lk-electron-titlebar">
      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label="Projeto">
        {hasProject ? (
          <TitlebarToggles activeTab={activeTab} />
        ) : isWorkshop ? (
          <TitlebarToggles activeTab={activeTab} isWorkshop />
        ) : isConsole ? (
          <TitlebarToggles activeTab={activeTab} isConsole consoleNav={consoleNav} />
        ) : null}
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
      ) : isWorkshop ? (
        <nav className="lk-electron-titlebar__center" aria-label="Seções do Workshop">
          {WORKSHOP_TABS.map((tab) => (
            <NavLink
              key={tab.id}
              to={`/workshop/${tab.id}`}
              title={tab.label}
              style={() => ({ ...tabStyle, ...(workshopTab === tab.id ? activeTabStyle : {}) })}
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

      <nav className="lk-electron-titlebar__actions" aria-label="Ações da conta">
        {ELECTRON_TITLEBAR_ACTION_ITEMS.map((item) => (
          <TitlebarActionButton key={item.id} item={item} active={item.id === activeMode} onNavigate={onNavigate} />
        ))}
        <ElectronProfileMenu />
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
  const workshopTab = useMemo(() => workshopTabFromPath(location.pathname), [location.pathname]);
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
      const nextMode = ELECTRON_TITLEBAR_ACTION_ITEMS[Number(match[1]) - 1]?.id;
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
      workshopTab={workshopTab}
      consoleNav={consoleNav}
    />
  );
}
