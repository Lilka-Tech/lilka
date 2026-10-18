import { useCallback, useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { RecordingsDropdown } from '@/client/lilka/features/projects/components/ActiveRecordingsMenu';
import { ProjectSwitcherDropdown } from '@/client/lilka/features/projects/components/ProjectSwitcherDropdown';
import { ProjectWorktreeSwitcher } from '@/client/lilka/features/projects/components/ProjectWorktreeSwitcher';
import { HarnessCategorySwitcher } from '@/client/lilka/features/projects/harness/HarnessCategorySwitcher';
import { projectHasGitWorkspace } from '@/client/lilka/features/projects/projectGitWorkspace';
import { resolveProjectsNavTarget } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { harnessHasLeftSidebar, projectWorkspaceContextFromPath } from '@/client/lilka/features/projects/workspacePathContext';
import { t as uiText } from '@/client/lilka/i18n';
import { appModePath, PROFILE_MENU_SURFACE_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';

export { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';

import { trpc } from '@/client/lilka/service';

type LeftPanelKind = 'none' | 'work' | 'harness-sections' | 'harness-workshop';

interface ElectronTitlebarProps {
  projectTitle?: string | null;
  projectId?: string | null;
  hasGitRepositories?: boolean;
  leftPanel?: LeftPanelKind;
}

function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  return parts[0] === 'projects' && parts[1] ? parts[1] : null;
}

/**
 * Zed-style docked toggle that lives in the fixed titlebar. It only becomes
 * visible (via CSS data-attrs) when the matching workspace panel is collapsed,
 * tucked against the titlebar on the correct side.
 */
function TitlebarDockToggle({
  side,
  label,
  icon,
  onClick,
}: {
  side: 'left' | 'right';
  label: string;
  icon: 'PanelLeftOpen' | 'PanelLeftClose' | 'PanelRightOpen' | 'PanelRightClose';
  onClick: () => void;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        className={`lk-titlebar-dock-toggle lk-titlebar-dock-toggle--${side}`}
        aria-label={label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        <Icon name={icon} size="sm" style={{ width: 15, height: 15 }} />
      </button>
    </Tooltip>
  );
}

export function ElectronTitlebar({ projectTitle, projectId, hasGitRepositories = false, leftPanel = 'none' }: ElectronTitlebarProps) {
  const { codeSidebarHidden, toggleCodeSidebarHidden } = useWorkspaceChrome();
  const inProjectWorkspace = Boolean(projectId);

  // Right toggle: fixed at the right extreme, always present on the work surface
  // (the changes/files side panel). Toggles open/close.
  const rightDock = inProjectWorkspace && leftPanel === 'work';

  // Harness surfaces host the category switcher (resources / workshop / settings)
  // in the titlebar center, replacing the former vertical category column.
  const isHarness = leftPanel === 'harness-sections' || leftPanel === 'harness-workshop';

  return (
    <div className="lk-electron-titlebar" data-left-panel={leftPanel}>
      {isHarness && projectId ? (
        <div className="lk-electron-titlebar__center">
          <HarnessCategorySwitcher projectId={projectId} />
        </div>
      ) : null}

      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label={uiText('console.project.a29580')}>
        <ProjectSwitcherDropdown currentProjectId={projectId} currentProjectName={projectTitle} />
        {inProjectWorkspace && hasGitRepositories && projectId ? <ProjectWorktreeSwitcher projectId={projectId} projectName={projectTitle} /> : null}
      </nav>

      <nav className="lk-electron-titlebar__actions" aria-label={uiText('components.projects.2ae76d')}>
        {isHarness && projectId ? (
          <Tooltip label={uiText('layouts.open.project.chat.7c3d9e')}>
            <NavLink
              to={`/projects/${projectId}/work`}
              className="lk-electron-titlebar__item"
              aria-label={uiText('layouts.open.project.chat.7c3d9e')}
              onMouseDown={(event) => event.preventDefault()}
            >
              <Icon name="Chat" size="sm" style={{ width: 15, height: 15 }} />
            </NavLink>
          </Tooltip>
        ) : null}
        <RecordingsDropdown />
        <Tooltip label={uiText('components.projects.2ae76d')}>
          <NavLink
            to="/projects"
            className="lk-electron-titlebar__item"
            aria-label={uiText('components.projects.2ae76d')}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Icon name="Home" size="sm" style={{ width: 15, height: 15 }} />
          </NavLink>
        </Tooltip>
      </nav>

      {rightDock ? (
        <TitlebarDockToggle
          side="right"
          label={codeSidebarHidden ? uiText('layouts.show.files.and.terminals.d6c239') : uiText('layouts.hide.side.panel.3eb496')}
          icon={codeSidebarHidden ? 'PanelRightOpen' : 'PanelRightClose'}
          onClick={toggleCodeSidebarHidden}
        />
      ) : null}
    </div>
  );
}

export function ElectronTitlebarContainer() {
  const { setMode } = useAppMode();
  const location = useLocation();
  const navigate = useNavigate();
  const activeProjectId = useMemo(() => projectIdFromPath(location.pathname), [location.pathname]);
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery({ id: activeProjectId ?? '' }, { enabled: Boolean(activeProjectId), staleTime: 30_000 });

  // Which left-side panel the current surface exposes, so the titlebar can dock
  // the matching collapse toggle and center the project dropdown correctly.
  const leftPanel = useMemo<'none' | 'work' | 'harness-sections' | 'harness-workshop'>(() => {
    if (!activeProjectId) return 'none';
    const { activeTab, harnessSubview } = projectWorkspaceContextFromPath(location.pathname, location.search);
    if (activeTab === 'work') return 'work';
    if (activeTab === 'harness' && harnessHasLeftSidebar(harnessSubview)) {
      return harnessSubview === 'workshop' ? 'harness-workshop' : 'harness-sections';
    }
    return 'none';
  }, [activeProjectId, location.pathname, location.search]);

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
      projectTitle={projectQuery.data?.name ?? null}
      projectId={activeProjectId}
      hasGitRepositories={projectHasGitWorkspace(projectQuery.data)}
      leftPanel={leftPanel}
    />
  );
}
