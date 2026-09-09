import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { CONSOLE_CATEGORIES, type ConsoleCategoryId, consolePath } from '@/client/lilka/features/console/console-navigation';
import { ProjectSwitcherDropdown } from '@/client/lilka/features/projects/components/ProjectSwitcherDropdown';
import { projectWorkspacePath, resolveProjectsNavTarget, writeProjectLastTab } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import {
  type AccountTabId,
  accountTabForSection,
  DEFAULT_PERSONAL_SETTINGS_SECTION,
  DEFAULT_SETTINGS_TAB_SECTION,
  isPersonalSettingsSection,
  personalSettingsPath,
} from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { appModeFromPathSegment, appModePath, PROFILE_MENU_SURFACE_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { ElectronProfileMenu } from '@/client/lilka/layouts/ElectronTitlebar/ElectronProfileMenu';
import { normalizeProjectWorkspaceTab } from '@/client/lilka/lib/routes';

export { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';

import { trpc } from '@/client/lilka/service';

interface ElectronTitlebarProps {
  activeMode: AppMode;
  onNavigate: (mode: AppMode) => void;
  projectTitle?: string | null;
  projectId?: string | null;
  activeTab: ProjectWorkspaceTab;
  activeConsoleCategory: ConsoleCategoryId;
  activeAccountTab: AccountTabId;
}

const PROJECT_TABS: Array<{ id: ProjectWorkspaceTab; label: string; icon: IconName }> = [
  { id: 'work', label: 'Work', icon: 'Chat' },
  { id: 'harness', label: 'Harness', icon: 'FolderOpen' },
];

const ACCOUNT_TABS: Array<{ id: AccountTabId; label: string; icon: IconName; to: string }> = [
  { id: 'perfil', label: uiText('settings.profile.d197d5'), icon: 'User', to: personalSettingsPath(DEFAULT_PERSONAL_SETTINGS_SECTION) },
  { id: 'configuracoes', label: uiText('inbox.settings.871f24'), icon: 'Settings', to: personalSettingsPath(DEFAULT_SETTINGS_TAB_SECTION) },
];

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

function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  return parts[0] === 'projects' && parts[1] ? parts[1] : null;
}

function activeTabFromPath(pathname: string): ProjectWorkspaceTab {
  const segment = pathname.split('/').filter(Boolean)[2];
  return normalizeProjectWorkspaceTab(segment);
}

function activeConsoleCategoryFromPath(pathname: string): ConsoleCategoryId {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'console') return CONSOLE_CATEGORIES[0].id;
  const match = CONSOLE_CATEGORIES.find((category) => category.id === parts[1]);
  return match?.id ?? CONSOLE_CATEGORIES[0].id;
}

function activeAccountTabFromPath(pathname: string): AccountTabId {
  const section = pathname.split('/').filter(Boolean)[1];
  if (isPersonalSettingsSection(section)) return accountTabForSection(section);
  return 'perfil';
}

export function ElectronTitlebar({
  activeMode,
  onNavigate,
  projectTitle,
  projectId,
  activeTab,
  activeConsoleCategory,
  activeAccountTab,
}: ElectronTitlebarProps) {
  const hasProject = Boolean(projectId);
  const isConsole = activeMode === 'console';
  const isSettings = activeMode === 'settings';

  return (
    <div className="lk-electron-titlebar">
      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label={uiText('console.project.a29580')}>
        <ProjectSwitcherDropdown currentProjectId={projectId} currentProjectName={projectTitle} />
      </nav>

      {hasProject && projectId ? (
        <nav className="lk-electron-titlebar__center" aria-label={uiText('layouts.project.areas.f115be')}>
          {PROJECT_TABS.map((tab) => (
            <NavLink
              key={tab.id}
              to={projectWorkspacePath(projectId, tab.id)}
              title={
                tab.id === 'work'
                  ? uiText('layouts.work.chat.run.and.monitor.ba894a')
                  : uiText('layouts.harness.manage.resources.and.configure.the.project.5be38b')
              }
              style={() => ({ ...tabStyle, ...(activeTab === tab.id ? activeTabStyle : {}) })}
              onClick={() => writeProjectLastTab(projectId, tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              <Icon name={tab.icon} size="sm" />
              {tab.label}
            </NavLink>
          ))}
        </nav>
      ) : isConsole ? (
        <nav className="lk-electron-titlebar__center" aria-label={uiText('components.console.categories.0188d3')}>
          {CONSOLE_CATEGORIES.map((category) => (
            <NavLink
              key={category.id}
              to={consolePath(category.id)}
              title={category.label}
              style={() => ({ ...tabStyle, ...(activeConsoleCategory === category.id ? activeTabStyle : {}) })}
              aria-current={activeConsoleCategory === category.id ? 'page' : undefined}
            >
              <Icon name={category.icon} size="sm" />
              {category.label}
            </NavLink>
          ))}
        </nav>
      ) : isSettings ? (
        <nav className="lk-electron-titlebar__center" aria-label={uiText('layouts.account.sections.ed4d2e')}>
          {ACCOUNT_TABS.map((tab) => (
            <NavLink
              key={tab.id}
              to={tab.to}
              title={tab.label}
              style={() => ({ ...tabStyle, ...(activeAccountTab === tab.id ? activeTabStyle : {}) })}
              aria-current={activeAccountTab === tab.id ? 'page' : undefined}
            >
              <Icon name={tab.icon} size="sm" />
              {tab.label}
            </NavLink>
          ))}
        </nav>
      ) : null}

      <nav className="lk-electron-titlebar__actions" aria-label={uiText('components.account.4d0751')}>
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
  const activeConsoleCategory = useMemo(() => activeConsoleCategoryFromPath(location.pathname), [location.pathname]);
  const activeAccountTab = useMemo(() => activeAccountTabFromPath(location.pathname), [location.pathname]);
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
      activeConsoleCategory={activeConsoleCategory}
      activeAccountTab={activeAccountTab}
    />
  );
}
