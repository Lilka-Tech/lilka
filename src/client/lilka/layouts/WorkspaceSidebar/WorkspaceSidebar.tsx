import type { CSSProperties, KeyboardEvent, ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { t as uiText } from '@/client/lilka/i18n';

const sidebarStyle: CSSProperties = {
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  position: 'relative',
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

const contentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
};

const titleStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flex: '1 1 auto',
  minWidth: 0,
  color: 'var(--lk-fg)',
  fontSize: 12.5,
  fontWeight: 650,
};

const titleTextStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const headerAccessoryStyle: CSSProperties = {
  flex: '0 0 auto',
  minWidth: 0,
  maxWidth: '70%',
};

const resizeHandleStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  right: -22,
  bottom: 0,
  width: 44,
  border: 0,
  margin: 0,
  padding: 0,
  background: 'transparent',
  cursor: 'col-resize',
  zIndex: 3,
  touchAction: 'none',
};

export interface WorkspaceSidebarProps {
  title: string;
  icon?: IconName;
  children: ReactNode;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  headerAccessory?: ReactNode;
  ariaLabel?: string;
  /** Hides the entire header row, including the collapse toggle. */
  hideHeader?: boolean;
  /** Hides only the collapse toggle while keeping title/accessory visible. */
  hideCollapseToggle?: boolean;
}

function clampWidth(width: number, minWidth: number, maxWidth: number): number {
  return Math.min(maxWidth, Math.max(minWidth, Math.round(width)));
}

export function WorkspaceSidebar({
  title,
  icon,
  children,
  width: expandedWidth = 288,
  minWidth = 224,
  maxWidth = 520,
  headerAccessory,
  ariaLabel = uiText('components.main.menu.e86ef4'),
  hideHeader = false,
  hideCollapseToggle = false,
}: WorkspaceSidebarProps) {
  const { mode } = useAppMode();
  const { sidebarCollapsed: sharedSidebarCollapsed, sidebarWidths, setSidebarWidth, toggleSidebarCollapsed } = useWorkspaceChrome();
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);
  const [resizing, setResizing] = useState(false);

  // When `hideCollapseToggle` is set, visibility is controlled externally (e.g. titlebar).
  const sidebarCollapsed = hideHeader || hideCollapseToggle ? false : sharedSidebarCollapsed;

  const expandedSidebarWidth = clampWidth(sidebarWidths[mode] ?? expandedWidth, minWidth, maxWidth);
  const width = sidebarCollapsed ? 56 : expandedSidebarWidth;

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
    (event: ReactPointerEvent<HTMLDivElement>) => {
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
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (sidebarCollapsed) return;
      if (event.key === 'Home') {
        event.preventDefault();
        setSidebarWidth(mode, minWidth);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        setSidebarWidth(mode, maxWidth);
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 16 : -16;
      setSidebarWidth(mode, clampWidth(expandedSidebarWidth + delta, minWidth, maxWidth));
    },
    [expandedSidebarWidth, maxWidth, minWidth, mode, setSidebarWidth, sidebarCollapsed],
  );

  return (
    <aside className="lk-workspace-sidebar" style={{ ...sidebarStyle, width }} aria-label={ariaLabel}>
      {!hideHeader && (
        <div style={sidebarCollapsed ? collapsedHeaderStyle : headerStyle}>
          {!hideCollapseToggle ? (
            <Tooltip label={sidebarCollapsed ? uiText('components.expand.menu.69d363') : uiText('components.collapse.menu.a6ade9')}>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={sidebarCollapsed ? uiText('components.expand.sidebar.9d8b65') : uiText('components.collapse.sidebar.bad673')}
                aria-expanded={!sidebarCollapsed}
                onClick={toggleSidebarCollapsed}
              >
                <Icon name="Menu" size="sm" />
              </Button>
            </Tooltip>
          ) : null}
          {!sidebarCollapsed && (
            <div style={titleStyle}>
              {icon && <Icon name={icon} size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />}
              <span style={titleTextStyle}>{title}</span>
            </div>
          )}
          {!sidebarCollapsed && headerAccessory && <div style={headerAccessoryStyle}>{headerAccessory}</div>}
        </div>
      )}

      {!sidebarCollapsed && children && <div style={contentStyle}>{children}</div>}

      {!sidebarCollapsed && (
        // biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role.
        <div
          role="separator"
          tabIndex={0}
          className="lk-sidebar-resize-handle"
          aria-label={uiText('components.resize.sidebar.5f3ee5')}
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={expandedSidebarWidth}
          aria-valuetext={uiText('layouts.pixels.wide.cf25c7', { value0: expandedSidebarWidth })}
          onPointerDown={startResize}
          onKeyDown={handleResizeKeyDown}
          style={resizeHandleStyle}
        />
      )}
    </aside>
  );
}
