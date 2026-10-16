import { type KeyboardEvent, type ReactNode, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { CHANGES_PANEL_MAX_VIEWPORT_RATIO, CHANGES_PANEL_MIN_WIDTH, clampChangesPanelWidth } from './workPanelSizing';
import { WorkPanelTabsHostProvider } from './workPanelTabsHostContext';
import { useWorkRightPanelExpand, WorkRightPanelExpandProvider } from './workRightPanelExpandContext';

export function ResizableWorkSidePanel({ children, resizeAriaLabel, storageKey }: { children: ReactNode; resizeAriaLabel: string; storageKey: string }) {
  return (
    <WorkRightPanelExpandProvider>
      <WorkPanelTabsHostProvider>
        <ResizableWorkSidePanelBody resizeAriaLabel={resizeAriaLabel} storageKey={storageKey}>
          {children}
        </ResizableWorkSidePanelBody>
      </WorkPanelTabsHostProvider>
    </WorkRightPanelExpandProvider>
  );
}

function ResizableWorkSidePanelBody({ children, resizeAriaLabel, storageKey }: { children: ReactNode; resizeAriaLabel: string; storageKey: string }) {
  const expand = useWorkRightPanelExpand();
  const expanded = expand?.expanded ?? false;
  const [preferredWidth, setWidth] = useState(() => readPanelWidth(storageKey));
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const clampedWidth = clampChangesPanelWidth(preferredWidth, viewportWidth);
  const width = expanded ? '100%' : clampedWidth;
  const [resizing, setResizing] = useState(false);
  const dragStart = useRef<{ x: number; width: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const publish = () => {
      if (expanded) {
        // Full-width mode hides titlebar actions; keep a narrow var so any leftover
        // titlebar rules do not push chrome off-screen.
        document.body.style.setProperty('--lk-right-sidebar-w', '44px');
        return;
      }
      document.body.style.setProperty('--lk-right-sidebar-w', `${clampedWidth}px`);
    };
    publish();
    window.addEventListener('resize', publish);
    return () => {
      window.removeEventListener('resize', publish);
      document.body.style.removeProperty('--lk-right-sidebar-w');
    };
  }, [clampedWidth, expanded]);

  useEffect(() => {
    if (!resizing || expanded) return;
    let frame = 0;
    let pendingWidth = dragStart.current?.width ?? CHANGES_PANEL_MIN_WIDTH;
    const publishWidth = () => {
      frame = 0;
      if (panelRef.current) panelRef.current.style.width = `${pendingWidth}px`;
      document.body.style.setProperty('--lk-right-sidebar-w', `${pendingWidth}px`);
    };
    const handleMove = (event: PointerEvent) => {
      if (!dragStart.current) return;
      pendingWidth = clampChangesPanelWidth(dragStart.current.width + dragStart.current.x - event.clientX, window.innerWidth);
      if (!frame) frame = requestAnimationFrame(publishWidth);
    };
    const handleUp = () => {
      if (frame) cancelAnimationFrame(frame);
      publishWidth();
      setWidth(pendingWidth);
      dragStart.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp, { once: true });
    document.addEventListener('pointercancel', handleUp, { once: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      document.removeEventListener('pointercancel', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizing, expanded]);

  useEffect(() => {
    const handleWindowResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  useEffect(() => {
    if (resizing || expanded) return;
    try {
      localStorage.setItem(storageKey, String(preferredWidth));
    } catch {
      /* localStorage may be unavailable */
    }
  }, [resizing, expanded, storageKey, preferredWidth]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (expanded) {
      expand?.setExpanded(false);
      return;
    }
    event.preventDefault();
    dragStart.current = { x: event.clientX, width: clampedWidth };
    setResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (expanded) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current + 16, window.innerWidth));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current - 16, window.innerWidth));
    }
  };

  const resizeMax = Math.max(CHANGES_PANEL_MIN_WIDTH, Math.floor(window.innerWidth * CHANGES_PANEL_MAX_VIEWPORT_RATIO));

  return (
    <div
      ref={panelRef}
      className="lk-work-side-panel lk-glass-surface"
      data-expanded={expanded ? 'true' : undefined}
      style={{
        width,
        minWidth: expanded ? 0 : CHANGES_PANEL_MIN_WIDTH,
        maxWidth: '100%',
        flexShrink: 0,
        display: 'flex',
        minHeight: 0,
        position: 'relative',
        borderLeft: '1px solid var(--lk-border)',
        boxShadow: '-1px 0 0 color-mix(in oklab, var(--lk-bg) 55%, transparent)',
      }}
    >
      {children}
      {!expanded ? (
        // biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role.
        <div
          role="separator"
          tabIndex={0}
          aria-label={resizeAriaLabel}
          aria-orientation="vertical"
          aria-valuemin={CHANGES_PANEL_MIN_WIDTH}
          aria-valuemax={resizeMax}
          aria-valuenow={clampedWidth}
          onPointerDown={startResize}
          onKeyDown={resizeWithKeyboard}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: -5,
            width: 10,
            zIndex: 5,
            cursor: 'col-resize',
            background: resizing ? 'linear-gradient(to right, transparent 4px, var(--lk-accent) 4px, var(--lk-accent) 6px, transparent 6px)' : 'transparent',
          }}
        />
      ) : null}
    </div>
  );
}

function readPanelWidth(storageKey: string): number {
  try {
    const stored = Number(localStorage.getItem(storageKey));
    return Number.isFinite(stored) && stored >= CHANGES_PANEL_MIN_WIDTH ? stored : 360;
  } catch {
    return 360;
  }
}
