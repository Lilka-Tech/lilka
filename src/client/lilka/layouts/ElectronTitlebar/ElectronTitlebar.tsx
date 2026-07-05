import type { KeyboardEvent } from 'react';
import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import {
  APP_MODE_NAV_ITEMS,
  type AppModeNavItem,
  appModeFromPathSegment,
  appModePath,
  ELECTRON_TITLEBAR_ACTION_ITEMS,
} from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { ElectronProfileMenu } from '@/client/lilka/layouts/ElectronTitlebar/ElectronProfileMenu';

interface ElectronTitlebarProps {
  activeMode: AppMode;
  onNavigate: (mode: AppMode) => void;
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
          {item.id === 'inbox' && <InboxBadge />}
        </span>
      </button>
    </Tooltip>
  );
}

export function ElectronTitlebar({ activeMode, onNavigate }: ElectronTitlebarProps) {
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

  return (
    <div className="lk-electron-titlebar">
      <nav className="lk-electron-titlebar__nav lk-electron-titlebar__nav--primary" aria-label="Navegação principal">
        {APP_MODE_NAV_ITEMS.map((item, index) => (
          <TitlebarNavButton
            key={item.id}
            item={item}
            active={item.id === activeMode}
            shortcutIndex={index}
            onNavigate={onNavigate}
            onKeyDown={handleKeyDown}
          />
        ))}
      </nav>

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

  return <ElectronTitlebar activeMode={activeMode} onNavigate={goTo} />;
}
