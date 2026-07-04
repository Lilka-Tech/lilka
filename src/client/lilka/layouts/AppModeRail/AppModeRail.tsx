import type { CSSProperties, KeyboardEvent } from 'react';
import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { isElectron } from '@/client/lilka/lib/electron';

interface AppModeNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
  path: string;
}

export const APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [
  { id: 'scout', label: 'Chat', icon: 'Chat', path: '/chat' },
  { id: 'forge', label: 'Código', icon: 'Code', path: '/code' },
  { id: 'projects', label: 'Projetos', icon: 'FolderOpen', path: '/projects' },
  { id: 'agents', label: 'Agentes', icon: 'Agents', path: '/agents' },
  { id: 'agencies', label: 'Agências', icon: 'Agency', path: '/agencies' },
  { id: 'console', label: 'Console', icon: 'Box', path: '/console' },
  { id: 'inbox', label: 'Inbox', icon: 'Bell', path: '/inbox' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
  { id: 'cowork', label: 'Arquivos', icon: 'Cowork', path: '/cowork' },
  { id: 'browser', label: 'Navegador', icon: 'Web', path: '/browser' },
];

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

export function appModePath(mode: AppMode): string {
  return APP_MODE_NAV_ITEMS.find((item) => item.id === mode)?.path ?? '/chat';
}

export function appModeFromPathSegment(segment: string | undefined): AppMode | null {
  if (!segment) return null;
  if (segment === 'chat' || segment === 'scout' || segment === 'studio') return 'scout';
  if (segment === 'code' || segment === 'forge') return 'forge';
  if (segment === 'agents') return 'agents';
  if (segment === 'agencies') return 'agencies';
  if (segment === 'agent-stack' || segment === 'vault' || segment === 'console' || segment === 'logs') return 'console';
  if (segment === 'marketplace' || segment === 'market') return 'marketplace';
  if (segment === 'inbox') return 'inbox';
  const item = APP_MODE_NAV_ITEMS.find((candidate) => candidate.id === segment);
  return item?.id ?? null;
}

export function AppModeRail() {
  const { mode, setMode } = useAppMode();
  const location = useLocation();
  const navigate = useNavigate();
  const routeMode = appModeFromPathSegment(location.pathname.split('/').filter(Boolean)[0]);
  const activeMode = routeMode ?? mode;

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
      const total = APP_MODE_NAV_ITEMS.length;
      const nextMode = APP_MODE_NAV_ITEMS[(currentIndex + delta + total) % total]?.id;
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
      const nextMode = APP_MODE_NAV_ITEMS[Number(match[1]) - 1]?.id;
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo]);

  if (isElectron()) {
    return (
      <div className="lk-electron-titlebar">
        <nav className="lk-electron-titlebar__nav" aria-label="Navegação principal">
          {APP_MODE_NAV_ITEMS.map((item, index) => {
            const active = item.id === activeMode;
            return (
              <Tooltip key={item.id} label={`${item.label} · Alt+${index + 1}`}>
                <button
                  className="lk-electron-titlebar__item"
                  type="button"
                  aria-label={`${item.label}. Atalho Alt+${index + 1}`}
                  aria-pressed={active}
                  aria-current={active ? 'page' : undefined}
                  aria-keyshortcuts={`Alt+${index + 1}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => goTo(item.id)}
                  onKeyDown={(event) => handleKeyDown(event, index)}
                >
                  <span className="lk-electron-titlebar__icon-wrap">
                    <Icon name={item.icon} size="sm" style={{ width: 14, height: 14 }} />
                    {item.id === 'inbox' && <InboxBadge />}
                  </span>
                </button>
              </Tooltip>
            );
          })}
        </nav>
      </div>
    );
  }

  return (
    <div className="lk-app-mode-dock-shell" data-auto-hide="true">
      <aside className="lk-app-mode-dock" aria-label="Navegação principal">
        <nav className="lk-app-mode-dock__nav">
          {APP_MODE_NAV_ITEMS.map((item, index) => {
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
