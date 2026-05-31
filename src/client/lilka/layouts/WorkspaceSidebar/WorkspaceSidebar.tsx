import type { CSSProperties, KeyboardEvent, ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { APP_MODES, type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';

interface WorkspaceNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
}

const ITEMS: readonly WorkspaceNavItem[] = [
  { id: 'cowork', label: 'Cowork', icon: 'Cowork' },
  { id: 'scout', label: 'Scout', icon: 'Search' },
  { id: 'forge', label: 'Forge', icon: 'Terminal' },
  { id: 'vault', label: 'Vault', icon: 'Box' },
  { id: 'logs', label: 'Logs', icon: 'File' },
  { id: 'agents', label: 'Agents', icon: 'Agents' },
  { id: 'agencies', label: 'Agencies', icon: 'Agency' },
  { id: 'projects', label: 'Projects', icon: 'FolderOpen' },
];

const sidebarStyle: CSSProperties = {
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  position: 'relative',
  transition: 'width 0.16s ease',
  zIndex: 40,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  gap: 8,
  minHeight: 52,
  padding: 8,
  borderBottom: '1px solid var(--lk-border)',
  flexShrink: 0,
};

const collapsedHeaderStyle: CSSProperties = {
  ...headerStyle,
  justifyContent: 'center',
  padding: '8px 6px',
};

const navRailStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '8px 6px',
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
};

const navItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  height: 36,
  padding: '0 10px',
  border: 'none',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left' as const,
  transition: 'background 0.12s, color 0.12s',
};

const navItemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const navItemCollapsedStyle: CSSProperties = {
  ...navItemStyle,
  justifyContent: 'center',
  padding: 0,
  height: 40,
  width: 40,
  margin: '0 auto',
};

const contentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
};

const resizeHandleStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  right: -3,
  bottom: 0,
  width: 6,
  border: 0,
  margin: 0,
  padding: 0,
  background: 'color-mix(in srgb, var(--lk-border-strong) 55%, transparent)',
  cursor: 'col-resize',
  zIndex: 3,
};

export interface WorkspaceSidebarProps {
  title: string;
  icon: IconName;
  children: ReactNode;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  headerAccessory?: ReactNode;
  ariaLabel?: string;
}

const isAppMode = (value: string | undefined): value is AppMode => Boolean(value && (APP_MODES as readonly string[]).includes(value));

function clampWidth(width: number, minWidth: number, maxWidth: number): number {
  return Math.min(maxWidth, Math.max(minWidth, Math.round(width)));
}

export function WorkspaceSidebar({
  title: _title,
  icon: _icon,
  children,
  width: expandedWidth = 288,
  minWidth = 224,
  maxWidth = 520,
  headerAccessory,
  ariaLabel = 'Menu principal',
}: WorkspaceSidebarProps) {
  const { mode, setMode } = useAppMode();
  const { sidebarCollapsed, sidebarWidths, setSidebarWidth, toggleSidebarCollapsed } = useWorkspaceChrome();
  const navigate = useNavigate();
  const location = useLocation();
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);
  const [resizing, setResizing] = useState(false);

  const routeMode = location.pathname.split('/').filter(Boolean)[0];
  const shouldRender = isAppMode(routeMode);
  const expandedSidebarWidth = clampWidth(sidebarWidths[mode] ?? expandedWidth, minWidth, maxWidth);
  const width = sidebarCollapsed ? 56 : expandedSidebarWidth;

  const goTo = useCallback(
    (next: AppMode) => {
      setMode(next);
      navigate(`/${next}`);
    },
    [navigate, setMode],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const total = ITEMS.length;
      const nextIndex = (currentIndex + delta + total) % total;
      const nextMode = ITEMS[nextIndex]?.id;
      if (!nextMode) return;
      goTo(nextMode);
    },
    [goTo],
  );

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const match = /^Digit([1-8])$/.exec(event.code);
      if (!match) return;
      const index = Number(match[1]) - 1;
      const nextMode = ITEMS[index]?.id;
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo]);

  useEffect(() => {
    if (!resizing) return;
    const onPointerMove = (event: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      setSidebarWidth(mode, clampWidth(start.width + event.clientX - start.x, minWidth, maxWidth));
    };
    const onPointerUp = () => {
      dragStartRef.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [maxWidth, minWidth, mode, resizing, setSidebarWidth]);

  const startResize = useCallback(
    (event: ReactPointerEvent<HTMLHRElement>) => {
      if (sidebarCollapsed) return;
      event.preventDefault();
      dragStartRef.current = { x: event.clientX, width: expandedSidebarWidth };
      setResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [expandedSidebarWidth, sidebarCollapsed],
  );

  const handleResizeKeyDown = useCallback(
    (event: KeyboardEvent<HTMLHRElement>) => {
      if (sidebarCollapsed || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 16 : -16;
      setSidebarWidth(mode, clampWidth(expandedSidebarWidth + delta, minWidth, maxWidth));
    },
    [expandedSidebarWidth, maxWidth, minWidth, mode, setSidebarWidth, sidebarCollapsed],
  );

  if (!shouldRender) return null;

  return (
    <aside
      className="lk-workspace-sidebar"
      style={{ ...sidebarStyle, width, transition: resizing ? 'none' : sidebarStyle.transition }}
      aria-label={ariaLabel}
    >
      <div style={sidebarCollapsed ? collapsedHeaderStyle : headerStyle}>
        <Tooltip label={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            aria-expanded={!sidebarCollapsed}
            onClick={toggleSidebarCollapsed}
          >
            <Icon name="Menu" size="sm" />
          </Button>
        </Tooltip>
        {!sidebarCollapsed && headerAccessory && <div style={{ flex: 1, minWidth: 0 }}>{headerAccessory}</div>}
      </div>

      {/* Navigation Rail */}
      <nav style={navRailStyle} aria-label="Navegação principal">
        {ITEMS.map((item, index) => {
          const active = item.id === mode;
          if (sidebarCollapsed) {
            return (
              <Tooltip key={item.id} label={`${item.label} · Alt+${index + 1}`}>
                <button
                  type="button"
                  aria-pressed={active}
                  aria-current={active ? 'page' : undefined}
                  aria-keyshortcuts={`Alt+${index + 1}`}
                  onClick={() => goTo(item.id)}
                  onKeyDown={(e) => handleKeyDown(e, index)}
                  style={{ ...navItemCollapsedStyle, ...(active ? navItemActiveStyle : {}) }}
                >
                  <Icon name={item.icon} size="sm" />
                </button>
              </Tooltip>
            );
          }
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              aria-current={active ? 'page' : undefined}
              aria-keyshortcuts={`Alt+${index + 1}`}
              title={`${item.label} · Alt+${index + 1}`}
              onClick={() => goTo(item.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              style={{ ...navItemStyle, ...(active ? navItemActiveStyle : {}) }}
            >
              <Icon name={item.icon} size="sm" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Page-specific sidebar content */}
      {!sidebarCollapsed && children && <div style={contentStyle}>{children}</div>}

      {!sidebarCollapsed && (
        <hr
          tabIndex={0}
          className="lk-sidebar-resize-handle"
          aria-label="Redimensionar menu lateral"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={expandedSidebarWidth}
          onPointerDown={startResize}
          onKeyDown={handleResizeKeyDown}
          style={{ ...resizeHandleStyle, background: resizing ? 'var(--lk-accent)' : resizeHandleStyle.background }}
        />
      )}
    </aside>
  );
}
