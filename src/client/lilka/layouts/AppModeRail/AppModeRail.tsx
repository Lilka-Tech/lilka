import type { CSSProperties, KeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { appModeFromPathSegment, appModePath, WEB_APP_MODE_NAV_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { ElectronTitlebarContainer, OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar';
import { isElectron } from '@/client/lilka/lib/electron';

export { APP_MODE_NAV_ITEMS, appModeFromPathSegment, appModePath, WEB_APP_MODE_NAV_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';

const itemStyle: CSSProperties = {
  minWidth: 52,
  height: 'auto',
  padding: '6px 8px 4px',
  border: '1px solid transparent',
  borderRadius: 12,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 3,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  transition: 'background 120ms ease, color 120ms ease, border-color 120ms ease, transform 120ms ease',
  transformOrigin: '50% 100%',
  fontFamily: 'inherit',
};

const activeItemStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

export function AppModeRail() {
  const { mode, setMode } = useAppMode();
  const location = useLocation();
  const navigate = useNavigate();
  const routeMode = appModeFromPathSegment(location.pathname.split('/').filter(Boolean)[0]);
  const activeMode = routeMode ?? mode;

  const isInsideProject = useMemo(() => {
    const parts = location.pathname.split('/').filter(Boolean);
    return parts[0] === 'projects' && Boolean(parts[1]);
  }, [location.pathname]);

  // When inside a project, show back arrow instead of FolderOpen for the projects button
  const navItems = useMemo(() => {
    if (!isInsideProject) return WEB_APP_MODE_NAV_ITEMS;
    return WEB_APP_MODE_NAV_ITEMS.map((item) => (item.id === 'projects' ? { ...item, icon: 'ChevL' as const, label: 'Voltar para projetos' } : item));
  }, [isInsideProject]);

  const goTo = useCallback(
    (next: AppMode) => {
      setMode(next);
      navigate(appModePath(next));
    },
    [navigate, setMode],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      const total = navItems.length;
      const nextMode = navItems[(currentIndex + delta + total) % total]?.id;
      if (nextMode) goTo(nextMode);
    },
    [goTo, navItems],
  );

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const match = /^Digit([1-9])$/.exec(event.code);
      if (!match) return;
      const nextMode = navItems[Number(match[1]) - 1]?.id;
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo, navItems]);

  if (isElectron()) {
    return <ElectronTitlebarContainer />;
  }

  return (
    <div className="lk-app-mode-dock-shell" data-auto-hide="true">
      <aside className="lk-app-mode-dock" aria-label="Navegação principal">
        <nav className="lk-app-mode-dock__nav">
          {navItems.map((item, index) => {
            const active = item.id === activeMode && !(isInsideProject && item.id === 'projects');
            return (
              <button
                key={item.id}
                className="lk-app-mode-dock-item"
                type="button"
                aria-label={`${item.label}. Atalho Alt+${index + 1}`}
                aria-pressed={active}
                aria-current={active ? 'page' : undefined}
                aria-keyshortcuts={`Alt+${index + 1}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => goTo(item.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                style={{ ...itemStyle, ...(active ? activeItemStyle : {}), position: 'relative' }}
              >
                <span style={{ position: 'relative', display: 'inline-flex' }}>
                  <Icon name={item.icon} size="lg" style={{ width: 18, height: 18 }} />
                  {item.id === 'inbox' && <InboxBadge />}
                </span>
                <span className="lk-app-mode-dock-item__label">{item.label}</span>
              </button>
            );
          })}
          {isInsideProject ? (
            <button
              className="lk-app-mode-dock-item"
              type="button"
              aria-label="Iniciar gravação"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => window.dispatchEvent(new CustomEvent(OPEN_RECORDING_MODAL_EVENT))}
              style={itemStyle}
            >
              <span style={{ position: 'relative', display: 'inline-flex' }}>
                <Icon name="Record" size="lg" style={{ width: 18, height: 18, color: '#ef4444' }} />
              </span>
              <span className="lk-app-mode-dock-item__label">Gravar</span>
            </button>
          ) : null}
        </nav>
      </aside>
    </div>
  );
}
