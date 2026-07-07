import type { KeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { ActiveRecordingsMenu } from '@/client/lilka/features/projects/components/ActiveRecordingsMenu';
import {
  APP_MODE_NAV_ITEMS,
  type AppModeNavItem,
  appModeFromPathSegment,
  appModePath,
  ELECTRON_TITLEBAR_ACTION_ITEMS,
} from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { ElectronProfileMenu } from '@/client/lilka/layouts/ElectronTitlebar/ElectronProfileMenu';

export const OPEN_RECORDING_MODAL_EVENT = 'lilka:open-recording-modal';
import { trpc } from '@/client/lilka/service';

interface ElectronTitlebarProps {
  activeMode: AppMode;
  onNavigate: (mode: AppMode) => void;
  projectTitle?: string | null;
  isInsideProject?: boolean;
}

function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  return parts[0] === 'projects' && parts[1] ? parts[1] : null;
}

function TitlebarNavButton({
  item,
  active,
  shortcutIndex,
  onNavigate,
  onKeyDown,
}: {
  item: AppModeNavItem;
  active: boolean;
  shortcutIndex?: number;
  onNavigate: (mode: AppMode) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
}) {
  const shortcutLabel = shortcutIndex !== undefined ? ` · Alt+${shortcutIndex + 1}` : '';

  return (
    <Tooltip label={`${item.label}${shortcutLabel}`}>
      <button
        className="lk-electron-titlebar__item"
        type="button"
        aria-label={shortcutIndex !== undefined ? `${item.label}. Atalho Alt+${shortcutIndex + 1}` : item.label}
        aria-pressed={active}
        aria-current={active ? 'page' : undefined}
        aria-keyshortcuts={shortcutIndex !== undefined ? `Alt+${shortcutIndex + 1}` : undefined}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onNavigate(item.id)}
        onKeyDown={shortcutIndex !== undefined ? (event) => onKeyDown(event, shortcutIndex) : undefined}
      >
        <span className="lk-electron-titlebar__icon-wrap">
          <Icon name={item.icon} size="sm" style={{ width: 14, height: 14 }} />
        </span>
      </button>
    </Tooltip>
  );
}

export function ElectronTitlebar({ activeMode, onNavigate, projectTitle, isInsideProject }: ElectronTitlebarProps) {
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      const total = APP_MODE_NAV_ITEMS.length;
      const nextMode = APP_MODE_NAV_ITEMS[(currentIndex + delta + total) % total]?.id;
      if (nextMode) onNavigate(nextMode);
    },
    [onNavigate],
  );

  // When inside a project, show back arrow instead of FolderOpen for the projects button
  const navItems = useMemo(() => {
    if (!isInsideProject) return APP_MODE_NAV_ITEMS;
    return APP_MODE_NAV_ITEMS.map((item) => (item.id === 'projects' ? { ...item, icon: 'ChevL' as const, label: 'Voltar para projetos' } : item));
  }, [isInsideProject]);

  return (
    <div className="lk-electron-titlebar">
      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label="Navegação principal">
        {navItems.map((item, index) => (
          <TitlebarNavButton
            key={item.id}
            item={item}
            active={item.id === activeMode && !isInsideProject}
            shortcutIndex={index}
            onNavigate={onNavigate}
            onKeyDown={handleKeyDown}
          />
        ))}
        {isInsideProject ? (
          <Tooltip label="Iniciar gravação">
            <button
              className="lk-electron-titlebar__item"
              type="button"
              aria-label="Iniciar gravação"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => window.dispatchEvent(new CustomEvent(OPEN_RECORDING_MODAL_EVENT))}
            >
              <span className="lk-electron-titlebar__icon-wrap">
                <Icon name="Record" size="sm" style={{ width: 14, height: 14, color: '#ef4444' }} />
              </span>
            </button>
          </Tooltip>
        ) : null}
        {isInsideProject ? <ActiveRecordingsMenu /> : null}
      </nav>

      {projectTitle ? (
        <div className="lk-electron-titlebar__project-title" title={projectTitle}>
          <span>{projectTitle}</span>
        </div>
      ) : null}

      <nav className="lk-electron-titlebar__actions" aria-label="Ações da conta">
        {ELECTRON_TITLEBAR_ACTION_ITEMS.map((item) => (
          <TitlebarNavButton key={item.id} item={item} active={item.id === activeMode} onNavigate={onNavigate} onKeyDown={handleKeyDown} />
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
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery({ id: activeProjectId ?? '' }, { enabled: Boolean(activeProjectId), staleTime: 30_000 });

  const goTo = useCallback(
    (next: AppMode) => {
      setMode(next);
      navigate(appModePath(next));
    },
    [navigate, setMode],
  );

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const match = /^Digit([1-9])$/.exec(event.code);
      if (!match) return;
      const nextMode = APP_MODE_NAV_ITEMS[Number(match[1]) - 1]?.id;
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo]);

  return (
    <ElectronTitlebar activeMode={activeMode} onNavigate={goTo} projectTitle={projectQuery.data?.name ?? null} isInsideProject={Boolean(activeProjectId)} />
  );
}
