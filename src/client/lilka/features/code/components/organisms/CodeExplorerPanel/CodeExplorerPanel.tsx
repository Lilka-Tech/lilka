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
    if (!stored) return fallback;
    const parsed = Number(stored);
    return Number.isFinite(parsed) ? parsed : fallback;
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
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragStartRef.current = { x: e.clientX, width };
      setResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [width],
  );

  const handleResizeKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Home') {
        e.preventDefault();
        setWidth(minWidth);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        setWidth(maxWidth);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setWidth((w) => clamp(w + (e.key === 'ArrowRight' ? 16 : -16), minWidth, maxWidth));
    },
    [minWidth, maxWidth],
  );

  const panelStyle: CSSProperties = {
    width: embedded ? '100%' : `clamp(${minWidth}px, ${width}px, min(${maxWidth}px, 100vw))`,
    flex: embedded ? 1 : undefined,
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minWidth: embedded ? 0 : minWidth,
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
    fontSize: 12,
    fontWeight: 650,
    letterSpacing: 0,
    color: 'var(--lk-fg-3)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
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
    background: resizing
      ? 'linear-gradient(to right, transparent 3px, var(--lk-accent) 3px, var(--lk-accent) 5px, transparent 5px)'
      : 'linear-gradient(to right, transparent 3px, color-mix(in srgb, var(--lk-border-strong) 45%, transparent) 3px, color-mix(in srgb, var(--lk-border-strong) 45%, transparent) 4px, transparent 4px)',
    cursor: 'col-resize',
    zIndex: 3,
    transition: resizing ? 'none' : 'background 0.15s',
  };
  const hasHeader = Boolean(title || toolbar);

  return (
    <aside style={panelStyle} aria-label={ariaLabel ?? (title ? `${title} panel` : 'Code panel')}>
      {hasHeader && (
        <div style={headerStyle}>
          {title && <span style={{ ...titleStyle, flexShrink: 0 }}>{title}</span>}
          {toolbar && <div style={{ flex: 1, minWidth: 0 }}>{toolbar}</div>}
        </div>
      )}
      <div style={contentStyle}>{children}</div>
      {!embedded && (
        // biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role.
        <div
          role="separator"
          tabIndex={0}
          aria-label="Redimensionar painel"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={width}
          aria-valuetext={`${width} pixels`}
          title="Arraste ou use as setas para redimensionar"
          onPointerDown={startResize}
          onKeyDown={handleResizeKeyDown}
          style={resizeHandleStyle}
        />
      )}
    </aside>
  );
}
