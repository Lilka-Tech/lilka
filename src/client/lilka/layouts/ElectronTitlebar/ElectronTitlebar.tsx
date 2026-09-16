import { useCallback, useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { RecordingsDropdown } from '@/client/lilka/features/projects/components/ActiveRecordingsMenu';
import { ProjectSwitcherDropdown } from '@/client/lilka/features/projects/components/ProjectSwitcherDropdown';
import { resolveProjectsNavTarget } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
import { appModePath, PROFILE_MENU_SURFACE_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';

export { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';

import { trpc } from '@/client/lilka/service';

interface ElectronTitlebarProps {
  projectTitle?: string | null;
  projectId?: string | null;
}

function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  return parts[0] === 'projects' && parts[1] ? parts[1] : null;
}

export function ElectronTitlebar({ projectTitle, projectId }: ElectronTitlebarProps) {
  return (
    <div className="lk-electron-titlebar">
      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label={uiText('console.project.a29580')}>
        <ProjectSwitcherDropdown currentProjectId={projectId} currentProjectName={projectTitle} />
      </nav>

      <nav className="lk-electron-titlebar__actions" aria-label={uiText('components.projects.2ae76d')}>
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
    </div>
  );
}

export function ElectronTitlebarContainer() {
  const { setMode } = useAppMode();
  const location = useLocation();
  const navigate = useNavigate();
  const activeProjectId = useMemo(() => projectIdFromPath(location.pathname), [location.pathname]);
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

  return <ElectronTitlebar projectTitle={projectQuery.data?.name ?? null} projectId={activeProjectId} />;
}
