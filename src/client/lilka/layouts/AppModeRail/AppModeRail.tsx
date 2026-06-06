import type { CSSProperties, KeyboardEvent } from 'react';
import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';

interface AppModeNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
  path: string;
}

export const APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [
  { id: 'cowork', label: 'Cowork', icon: 'Cowork', path: '/cowork' },
  { id: 'scout', label: 'Chat', icon: 'Chat', path: '/chat' },
  { id: 'forge', label: 'Code', icon: 'Code', path: '/code' },
  { id: 'vault', label: 'Agent Stack', icon: 'Box', path: '/agent-stack' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
  { id: 'logs', label: 'Logs', icon: 'File', path: '/logs' },
  { id: 'agents', label: 'Agents', icon: 'Agents', path: '/agents' },
  { id: 'agencies', label: 'Agencies', icon: 'Agency', path: '/agencies' },
  { id: 'projects', label: 'Projects', icon: 'FolderOpen', path: '/projects' },
];

const railStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  bottom: 0,
  width: 58,
  zIndex: 120,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'flex-start',
  padding: '8px 6px',
  boxSizing: 'border-box',
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  overflow: 'visible',
};

const navStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 4,
  overflow: 'visible',
};

const itemStyle: CSSProperties = {
  width: 44,
  height: 44,
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'transparent',
  borderRadius: 12,
  display: 'grid',
  placeItems: 'center',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  transition: 'background 120ms ease, color 120ms ease, border-color 120ms ease, transform 120ms ease',
  transformOrigin: '50% 50%',
};

const activeItemStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  borderColor: 'color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

export function appModePath(mode: AppMode): string {
  return APP_MODE_NAV_ITEMS.find((item) => item.id === mode)?.path ?? '/chat';
}

export function appModeFromPathSegment(segment: string | undefined): AppMode | null {
  if (!segment) return null;
  if (segment === 'chat' || segment === 'scout' || segment === 'studio') return 'scout';
  if (segment === 'code' || segment === 'forge') return 'forge';
  if (segment === 'agent-stack' || segment === 'vault' || segment === 'console') return 'vault';
  if (segment === 'marketplace' || segment === 'market') return 'marketplace';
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

  return (
    <aside style={railStyle} aria-label="Navegação principal">
      <nav style={navStyle}>
        {APP_MODE_NAV_ITEMS.map((item, index) => {
          const active = item.id === activeMode;
          return (
            <Tooltip key={item.id} label={item.label}>
              <button
                className="lk-app-mode-dock-item"
                type="button"
                aria-label={`${item.label}. Atalho Alt+${index + 1}`}
                aria-pressed={active}
                aria-current={active ? 'page' : undefined}
                aria-keyshortcuts={`Alt+${index + 1}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => goTo(item.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                style={{ ...itemStyle, ...(active ? activeItemStyle : {}) }}
              >
                <Icon name={item.icon} size="lg" style={{ width: 18, height: 18 }} />
              </button>
            </Tooltip>
          );
        })}
      </nav>
    </aside>
  );
}
