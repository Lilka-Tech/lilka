import type { CSSProperties, KeyboardEvent } from 'react';
import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { resolveProjectsNavTarget } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { appModeFromPathSegment, appModePath, WEB_APP_MODE_NAV_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { ElectronTitlebarContainer } from '@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar';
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

  const goTo = useCallback(
    (next: AppMode) => {
      setMode(next);
      const path = next === 'projects' ? resolveProjectsNavTarget(location.pathname) : appModePath(next);
      navigate(path);
    },
    [location.pathname, navigate, setMode],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      const total = WEB_APP_MODE_NAV_ITEMS.length;
      const nextMode = WEB_APP_MODE_NAV_ITEMS[(currentIndex + delta + total) % total]?.id;
      if (nextMode) goTo(nextMode);
    },
    [goTo],
  );

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const match = /^Digit([1-9])$/.exec(event.code);
      if (!match) return;
      const nextMode = WEB_APP_MODE_NAV_ITEMS[Number(match[1]) - 1]?.id;
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo]);

  if (isElectron()) {
    return <ElectronTitlebarContainer />;
  }

  return (
    <div className="lk-app-mode-dock-shell" data-auto-hide="true">
      <aside className="lk-app-mode-dock" aria-label="Navegação principal">
        <nav className="lk-app-mode-dock__nav">
          {WEB_APP_MODE_NAV_ITEMS.map((item, index) => {
            const active = item.id === activeMode;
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
        </nav>
      </aside>
    </div>
  );
}
