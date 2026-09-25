import { type ReactNode, useCallback, useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { RecordingsDropdown } from '@/client/lilka/features/projects/components/ActiveRecordingsMenu';
import { ProjectSwitcherDropdown } from '@/client/lilka/features/projects/components/ProjectSwitcherDropdown';
import { HarnessCategorySwitcher } from '@/client/lilka/features/projects/harness/HarnessCategorySwitcher';
import { useProjectWorktreeSelection } from '@/client/lilka/features/projects/hooks/useProjectWorktreeSelection';
import { resolveProjectsNavTarget } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { WorkspaceChangesBar } from '@/client/lilka/features/projects/views/WorkspaceChangesBar';
import { harnessHasLeftSidebar, projectWorkspaceContextFromPath } from '@/client/lilka/features/projects/workspacePathContext';
import { t as uiText } from '@/client/lilka/i18n';
import { appModePath, PROFILE_MENU_SURFACE_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { isWorkSidebarRail } from '@/client/lilka/layouts/WorkspaceSidebar/WorkspaceSidebar';

export { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';

import { trpc } from '@/client/lilka/service';

type LeftPanelKind = 'none' | 'work' | 'harness-sections' | 'harness-workshop';

interface ElectronTitlebarProps {
  projectTitle?: string | null;
  projectId?: string | null;
  leftPanel?: LeftPanelKind;
  /** Whether the current work view is the archived list (for the archived pin). */
  workArchived?: boolean;
  /** Toggle the archived work view. */
  onToggleArchived?: () => void;
  /** Left work sidebar is in minified rail mode — archived pin is unavailable. */
  workLeftSidebarRail?: boolean;
  /** Branch/workspace selector rendered next to the Home action (always visible). */
  branchSelector?: ReactNode;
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

export function ElectronTitlebar({
  projectTitle,
  projectId,
  leftPanel = 'none',
  workArchived = false,
  onToggleArchived,
  workLeftSidebarRail = false,
  branchSelector,
}: ElectronTitlebarProps) {
  const { workLeftSidebarHidden, toggleWorkLeftSidebarHidden, codeSidebarHidden, toggleCodeSidebarHidden } = useWorkspaceChrome();
  const inProjectWorkspace = Boolean(projectId);

  // Left toggle: fixed at the left extreme of the titlebar. Only the Work surface
  // exposes a collapsible left sidebar; the Harness has no titlebar toggle.
  const leftDock = (() => {
    if (!inProjectWorkspace) return null;
    if (leftPanel === 'work') {
      return {
        hidden: workLeftSidebarHidden,
        label: workLeftSidebarHidden ? uiText('components.show.conversation.list.ef815c') : uiText('layouts.hide.conversation.list.a8ffe4'),
        onClick: toggleWorkLeftSidebarHidden,
      };
    }
    return null;
  })();

  // Right toggle: fixed at the right extreme, always present on the work surface
  // (the changes/files side panel). Toggles open/close.
  const rightDock = inProjectWorkspace && leftPanel === 'work';

  // Harness surfaces host the category switcher (resources / workshop / settings)
  // in the titlebar center, replacing the former vertical category column.
  const isHarness = leftPanel === 'harness-sections' || leftPanel === 'harness-workshop';

  return (
    <div className="lk-electron-titlebar" data-left-panel={leftPanel}>
      {leftDock ? (
        <TitlebarDockToggle side="left" label={leftDock.label} icon={leftDock.hidden ? 'PanelLeftOpen' : 'PanelLeftClose'} onClick={leftDock.onClick} />
      ) : null}

      {isHarness && projectId ? (
        <div className="lk-electron-titlebar__center">
          <HarnessCategorySwitcher projectId={projectId} />
        </div>
      ) : null}

      {/* Archived pin: small icon docked left, just inside the open sidebar. */}
      {leftPanel === 'work' && !workLeftSidebarHidden && onToggleArchived ? (
        <Tooltip
          label={
            workLeftSidebarRail
              ? uiText('components.expand.sidebar.9d8b65')
              : workArchived
                ? uiText('components.conversations.86d0e6')
                : uiText('components.archived.40f199')
          }
        >
          <button
            type="button"
            className="lk-work-archived-pin"
            aria-label={uiText('components.archived.40f199')}
            aria-pressed={workArchived}
            disabled={workLeftSidebarRail}
            onMouseDown={(event) => event.preventDefault()}
            onClick={workLeftSidebarRail ? undefined : onToggleArchived}
          >
            <Icon name="Archive" size="sm" style={{ width: 15, height: 15 }} />
          </button>
        </Tooltip>
      ) : null}

      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label={uiText('console.project.a29580')}>
        <ProjectSwitcherDropdown currentProjectId={projectId} currentProjectName={projectTitle} />
      </nav>

      <nav className="lk-electron-titlebar__actions" aria-label={uiText('components.projects.2ae76d')}>
        {branchSelector}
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

/**
 * Branch/workspace selector rendered in the titlebar next to Home. Uses the
 * shared worktree hook (same tRPC cache as the review panel). The active branch
 * reflects the server-stored project workspace selection. Renders nothing when
 * the project has no git worktrees.
 */
function TitlebarBranchSelector({ projectId }: { projectId: string }) {
  const worktree = useProjectWorktreeSelection(projectId);
  const activeRepository = worktree.resolveActiveRepository();
  const activeMember = worktree.resolveActiveMember();
  if (!activeRepository) return null;
  const activateByPath = (repositoryPath: string, worktreePath: string) => {
    const repository = worktree.repositories.find((item) => item.repositoryPath === repositoryPath);
    const descriptor = repository?.worktrees.find((item) => item.worktreePath === worktreePath);
    if (descriptor) worktree.onActivateWorkspace(descriptor);
  };
  return (
    <div className="lk-titlebar-branch-selector">
      <WorkspaceChangesBar
        repositories={worktree.repositories}
        activeRepository={activeRepository}
        activeMember={activeMember}
        showRepositoryPicker={worktree.hasMultipleRepositories}
        actionsDisabled={worktree.actionsDisabled}
        onSelectRepository={worktree.onSelectRepository}
        onSelectWorktree={activateByPath}
        onActivateWorkspace={(descriptor) => worktree.onActivateWorkspace(descriptor)}
        onCreateWorktree={(repositoryPath, branch) => worktree.onCreateWorktree(repositoryPath, branch)}
        onDeleteWorktree={(descriptor) => worktree.onDeleteWorktree(descriptor)}
      />
    </div>
  );
}

export function ElectronTitlebarContainer() {
  const { mode, setMode } = useAppMode();
  const { sidebarWidths, workLeftSidebarHidden } = useWorkspaceChrome();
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

  // Archived work view state + toggle for the titlebar pin (work surface only).
  const workArchived = useMemo(() => {
    if (leftPanel !== 'work') return false;
    const { workView } = projectWorkspaceContextFromPath(location.pathname, location.search);
    return workView === 'archived';
  }, [leftPanel, location.pathname, location.search]);

  const workLeftSidebarRail = useMemo(() => {
    if (workLeftSidebarHidden) return false;
    const width = sidebarWidths[mode] ?? 288;
    return isWorkSidebarRail(width);
  }, [mode, sidebarWidths, workLeftSidebarHidden]);

  const onToggleArchived = useCallback(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('view') === 'archived') {
      params.delete('view');
      params.delete('archive');
    } else {
      params.set('view', 'archived');
      params.delete('conversation');
      params.delete('agency');
      params.delete('task');
    }
    const query = params.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}`);
  }, [location.pathname, location.search, navigate]);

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
      leftPanel={leftPanel}
      workArchived={workArchived}
      onToggleArchived={onToggleArchived}
      workLeftSidebarRail={workLeftSidebarRail}
      branchSelector={activeProjectId && leftPanel === 'work' ? <TitlebarBranchSelector projectId={activeProjectId} /> : null}
    />
  );
}
