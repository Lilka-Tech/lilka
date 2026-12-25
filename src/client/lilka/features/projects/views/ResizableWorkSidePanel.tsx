import { type KeyboardEvent, type ReactNode, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { CHANGES_PANEL_DEFAULT_WIDTH, CHANGES_PANEL_MIN_WIDTH, clampChangesPanelWidth, getChangesPanelMaxWidth } from './workPanelSizing';
import { WorkPanelTabsHostProvider } from './workPanelTabsHostContext';

export function ResizableWorkSidePanel({ children, resizeAriaLabel, storageKey }: { children: ReactNode; resizeAriaLabel: string; storageKey: string }) {
  return (
    <WorkPanelTabsHostProvider>
      <ResizableWorkSidePanelBody resizeAriaLabel={resizeAriaLabel} storageKey={storageKey}>
        {children}
      </ResizableWorkSidePanelBody>
    </WorkPanelTabsHostProvider>
  );
}

function ResizableWorkSidePanelBody({ children, resizeAriaLabel, storageKey }: { children: ReactNode; resizeAriaLabel: string; storageKey: string }) {
  const [preferredWidth, setWidth] = useState(() => readPanelWidth(storageKey));
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const clampedWidth = clampChangesPanelWidth(preferredWidth, viewportWidth);
  const [resizing, setResizing] = useState(false);
  const dragStart = useRef<{ x: number; width: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const publish = () => {
      document.body.style.setProperty('--lk-right-sidebar-w', `${clampedWidth}px`);
    };
    publish();
    window.addEventListener('resize', publish);
    return () => {
      window.removeEventListener('resize', publish);
      document.body.style.removeProperty('--lk-right-sidebar-w');
    };
  }, [clampedWidth]);

  useEffect(() => {
    if (!resizing) return;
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
    if (event.detail >= 2) return;
    event.preventDefault();
    dragStart.current = { x: event.clientX, width: clampedWidth };
    setResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const resetWidth = () => {
    const nextWidth = clampChangesPanelWidth(CHANGES_PANEL_DEFAULT_WIDTH, window.innerWidth);
    if (panelRef.current) panelRef.current.style.width = `${nextWidth}px`;
    document.body.style.setProperty('--lk-right-sidebar-w', `${nextWidth}px`);
    setWidth(nextWidth);
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current + 16, window.innerWidth));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current - 16, window.innerWidth));
    } else if (event.key === 'Home') {
      event.preventDefault();
      resetWidth();
    }
  };

  const resizeMax = getChangesPanelMaxWidth(viewportWidth);

  return (
    <div
      ref={panelRef}
      className="lk-work-side-panel lk-glass-surface"
      style={{
        width: clampedWidth,
        minWidth: CHANGES_PANEL_MIN_WIDTH,
        maxWidth: resizeMax,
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
        className="lk-work-side-panel__resizer"
        data-resizing={resizing ? 'true' : 'false'}
        aria-label={resizeAriaLabel}
        title={uiText('work.resize.doubleClickReset')}
        aria-orientation="vertical"
        aria-valuemin={CHANGES_PANEL_MIN_WIDTH}
        aria-valuemax={resizeMax}
        aria-valuenow={clampedWidth}
        onPointerDown={startResize}
        onDoubleClick={resetWidth}
        onKeyDown={resizeWithKeyboard}
      />
    </div>
  );
}

function readPanelWidth(storageKey: string): number {
  try {
    const stored = Number(localStorage.getItem(storageKey));
    return Number.isFinite(stored) && stored >= CHANGES_PANEL_MIN_WIDTH ? stored : CHANGES_PANEL_DEFAULT_WIDTH;
  } catch {
    return CHANGES_PANEL_DEFAULT_WIDTH;
  }
}
