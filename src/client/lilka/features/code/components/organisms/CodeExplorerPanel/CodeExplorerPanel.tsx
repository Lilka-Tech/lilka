import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

interface CodeExplorerPanelProps {
  children: ReactNode;
  title?: string;
  ariaLabel?: string;
  toolbar?: ReactNode;
  embedded?: boolean;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
}

const STORAGE_KEY = 'lilka:code:explorerWidth';

function readWidth(fallback: number): number {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return Number(stored);
  } catch {
    /* ignore */
  }
  return fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function CodeExplorerPanel({
  children,
  title,
  ariaLabel,
  toolbar,
  embedded = false,
  width: defaultWidth = 260,
  minWidth = 180,
  maxWidth = 560,
}: CodeExplorerPanelProps) {
  const [width, setWidth] = useState(() => clamp(readWidth(defaultWidth), minWidth, maxWidth));
  const [resizing, setResizing] = useState(false);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    if (embedded || resizing) return;
    try {
      localStorage.setItem(STORAGE_KEY, String(width));
    } catch {
      /* ignore */
    }
  }, [embedded, width, resizing]);

  useEffect(() => {
    if (embedded || !resizing) return;
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      setWidth(clamp(start.width + e.clientX - start.x, minWidth, maxWidth));
    };
    const onUp = () => {
      dragStartRef.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [embedded, maxWidth, minWidth, resizing]);

  const startResize = useCallback(
    (e: ReactPointerEvent<HTMLHRElement>) => {
      e.preventDefault();
      dragStartRef.current = { x: e.clientX, width };
      setResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [width],
  );

  const handleResizeKeyDown = useCallback(
    (e: KeyboardEvent<HTMLHRElement>) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setWidth((w) => clamp(w + (e.key === 'ArrowRight' ? 16 : -16), minWidth, maxWidth));
    },
    [minWidth, maxWidth],
  );

  const panelStyle: CSSProperties = {
    width: embedded ? '100%' : width,
    flex: embedded ? 1 : undefined,
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    background: 'var(--lk-bg-2)',
    borderRight: embedded ? 0 : '1px solid var(--lk-border)',
    position: 'relative',
    transition: resizing ? 'none' : undefined,
    overflow: 'hidden',
  };

  const headerStyle: CSSProperties = {
    height: 36,
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '0 10px',
    borderBottom: '1px solid var(--lk-border)',
    flexShrink: 0,
  };

  const titleStyle: CSSProperties = {
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: 'var(--lk-fg-3)',
  };

  const contentStyle: CSSProperties = {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    overflow: 'hidden',
  };

  const resizeHandleStyle: CSSProperties = {
    position: 'absolute',
    top: 0,
    right: -4,
    bottom: 0,
    width: 8,
    border: 0,
    margin: 0,
    padding: 0,
    background: 'transparent',
    cursor: 'col-resize',
    zIndex: 3,
  };
  const hasHeader = Boolean(title || toolbar);

  return (
    <aside style={panelStyle} aria-label={ariaLabel ?? (title ? `${title} panel` : 'Code panel')}>
      {hasHeader && (
        <div style={headerStyle}>
          {title && <span style={titleStyle}>{title}</span>}
          {toolbar && <div style={{ flex: 1, minWidth: 0 }}>{toolbar}</div>}
        </div>
      )}
      <div style={contentStyle}>{children}</div>
      {!embedded && (
        <hr
          tabIndex={0}
          aria-label="Redimensionar painel"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={width}
          title="Arraste para redimensionar"
          onPointerDown={startResize}
          onKeyDown={handleResizeKeyDown}
          style={resizeHandleStyle}
        />
      )}
    </aside>
  );
}
