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
  { id: 'console', label: 'Console', icon: 'Console' },
  { id: 'studio', label: 'Studio', icon: 'Chat' },
  { id: 'cowork', label: 'Cowork', icon: 'Cowork' },
  { id: 'code', label: 'Code', icon: 'CodeM' },
];

const SHORTCUT_MODES: readonly AppMode[] = ITEMS.map((item) => item.id);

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

const contentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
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

const itemStyle: CSSProperties = {
  width: '100%',
  height: 34,
  border: 0,
  borderRadius: 8,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12.5,
  fontWeight: 500,
  transition: 'background 0.12s, color 0.12s, box-shadow 0.12s',
};

const modeDropdownStyle: CSSProperties = {
  position: 'relative',
};

const modeSwitchBaseStyle: CSSProperties = {
  position: 'relative',
  display: 'grid',
  minWidth: 0,
  height: 36,
  padding: 3,
  border: '1px solid var(--lk-border)',
  borderRadius: 9,
  background: 'color-mix(in srgb, var(--lk-bg) 84%, var(--lk-bg-2))',
  boxSizing: 'border-box',
  overflow: 'hidden',
  isolation: 'isolate',
};

const modeSwitchIndicatorBaseStyle: CSSProperties = {
  position: 'absolute',
  top: 3,
  bottom: 3,
  left: 3,
  borderRadius: 7,
  background: 'var(--lk-panel)',
  border: '1px solid color-mix(in srgb, var(--lk-accent) 34%, transparent)',
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.12)',
  transition: 'transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), width 0.16s ease',
  pointerEvents: 'none',
  zIndex: 0,
};

const modeSwitchButtonStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  minWidth: 0,
  height: 28,
  border: 0,
  borderRadius: 7,
  background: 'transparent',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  padding: '0 7px',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 11.5,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  transition: 'color 0.14s ease',
};

const collapsedModeButtonStyle: CSSProperties = {
  ...itemStyle,
  justifyContent: 'center',
  padding: 0,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  boxShadow: 'var(--lk-sh-1)',
};

const footerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: 8,
  borderTop: '1px solid var(--lk-border)',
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
  const activeItem = ITEMS.find((item) => item.id === mode) ?? ITEMS[0];
  const compactModeSwitch = expandedSidebarWidth < 280;
  const activeIndex = Math.max(
    0,
    ITEMS.findIndex((item) => item.id === mode),
  );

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
      const match = /^Digit([1-4])$/.exec(event.code);
      if (!match) return;
      const index = Number(match[1]) - 1;
      const nextMode = SHORTCUT_MODES[index];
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
      style={{
        ...sidebarStyle,
        width,
        transition: resizing ? 'none' : sidebarStyle.transition,
      }}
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
            title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            onClick={toggleSidebarCollapsed}
          >
            <Icon name="Menu" size="sm" />
          </Button>
        </Tooltip>
        {!sidebarCollapsed && headerAccessory && <div style={{ flex: 1, minWidth: 0 }}>{headerAccessory}</div>}
      </div>

      {!sidebarCollapsed && <div style={contentStyle}>{children}</div>}

      <div style={{ ...footerStyle, marginTop: 'auto' }}>
        <div style={modeDropdownStyle}>
          {sidebarCollapsed ? (
            <Tooltip label={`Modo atual: ${activeItem.label}`}>
              <button
                type="button"
                aria-label={`Modo atual: ${activeItem.label}`}
                title={activeItem.label}
                onClick={() => goTo(activeItem.id)}
                style={collapsedModeButtonStyle}
              >
                <Icon name={activeItem.icon} size="sm" />
              </button>
            </Tooltip>
          ) : (
            <div
              style={{
                ...modeSwitchBaseStyle,
                gridTemplateColumns: compactModeSwitch ? `repeat(${ITEMS.length}, 32px)` : `repeat(${ITEMS.length}, minmax(0, 1fr))`,
                width: compactModeSwitch ? 'max-content' : '100%',
                maxWidth: '100%',
                marginInline: compactModeSwitch ? 'auto' : undefined,
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  ...modeSwitchIndicatorBaseStyle,
                  width: compactModeSwitch ? 32 : `calc((100% - 6px) / ${ITEMS.length})`,
                  transform: compactModeSwitch ? `translateX(${activeIndex * 32}px)` : `translateX(${activeIndex * 100}%)`,
                }}
              />
              {ITEMS.map((item, index) => {
                const active = item.id === mode;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    aria-current={active ? 'page' : undefined}
                    aria-keyshortcuts={`Alt+${index + 1}`}
                    title={`${item.label} · Alt+${index + 1}`}
                    onClick={() => goTo(item.id)}
                    onKeyDown={(event) => {
                      handleKeyDown(event, index);
                    }}
                    style={{
                      ...modeSwitchButtonStyle,
                      color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                      padding: compactModeSwitch ? 0 : modeSwitchButtonStyle.padding,
                    }}
                  >
                    <Icon name={item.icon} size="sm" />
                    {!compactModeSwitch && <span>{item.label}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {!sidebarCollapsed && (
        <hr
          tabIndex={0}
          className="lk-sidebar-resize-handle"
          aria-label="Redimensionar menu lateral"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={expandedSidebarWidth}
          title="Arraste para redimensionar"
          onPointerDown={startResize}
          onKeyDown={handleResizeKeyDown}
          style={{ ...resizeHandleStyle, background: resizing ? 'var(--lk-accent)' : resizeHandleStyle.background }}
        />
      )}
    </aside>
  );
}
