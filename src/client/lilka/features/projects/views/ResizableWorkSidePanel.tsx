import { type KeyboardEvent, type ReactNode, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { CHANGES_PANEL_MAX_VIEWPORT_RATIO, CHANGES_PANEL_MIN_WIDTH, clampChangesPanelWidth } from './workPanelSizing';

export function ResizableWorkSidePanel({ children, resizeAriaLabel, storageKey }: { children: ReactNode; resizeAriaLabel: string; storageKey: string }) {
  const [preferredWidth, setWidth] = useState(() => readPanelWidth(storageKey));
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const width = clampChangesPanelWidth(preferredWidth, viewportWidth);
  const [resizing, setResizing] = useState(false);
  const dragStart = useRef<{ x: number; width: number } | null>(null);

  // Publish the live panel width so the fixed titlebar can dock its actions over
  // the panel (Zed-style). Cleared on unmount so the collapsed layout falls back
  // to the CSS default (and the actions dock via data-work-right-panel="false").
  useEffect(() => {
    document.body.style.setProperty('--lk-right-sidebar-w', `${width}px`);
    return () => {
      document.body.style.removeProperty('--lk-right-sidebar-w');
    };
  }, [width]);

  useEffect(() => {
    if (!resizing) return;
    const handleMove = (event: PointerEvent) => {
      if (!dragStart.current) return;
      setWidth(clampChangesPanelWidth(dragStart.current.width + dragStart.current.x - event.clientX, window.innerWidth));
    };
    const handleUp = () => {
      dragStart.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizing]);

  useEffect(() => {
    const handleWindowResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  useEffect(() => {
    if (resizing) return;
    try {
      localStorage.setItem(storageKey, String(preferredWidth));
    } catch {
      /* localStorage may be unavailable */
    }
  }, [resizing, storageKey, preferredWidth]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragStart.current = { x: event.clientX, width };
    setResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current + 16, window.innerWidth));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current - 16, window.innerWidth));
    }
  };

  return (
    <div
      className="lk-work-side-panel"
      style={{
        width,
        minWidth: CHANGES_PANEL_MIN_WIDTH,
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
      {/* biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role. */}
      <div
        role="separator"
        tabIndex={0}
        aria-label={resizeAriaLabel}
        aria-orientation="vertical"
        aria-valuemin={CHANGES_PANEL_MIN_WIDTH}
        aria-valuemax={Math.max(CHANGES_PANEL_MIN_WIDTH, Math.floor(window.innerWidth * CHANGES_PANEL_MAX_VIEWPORT_RATIO))}
        aria-valuenow={width}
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
