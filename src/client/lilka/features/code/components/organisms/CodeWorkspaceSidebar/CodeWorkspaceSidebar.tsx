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
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { CodeSidebarFooter } from '@/client/lilka/features/code/components/molecules/CodeSidebarFooter';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { CodeExplorerPanel } from '@/client/lilka/features/code/components/organisms/CodeExplorerPanel';

const STORAGE_KEY = 'lilka:cowork:codeSidebarWidth';

function readWidth(fallback: number): number {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return fallback;
    const parsed = Number(stored);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

const sidebarShellStyle: CSSProperties = {
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  height: '100%',
  background: 'var(--lk-bg-2)',
  overflow: 'hidden',
  position: 'relative',
};

export interface CodeWorkspaceSidebarProps {
  filesPlacement: 'left' | 'right';
  refreshToken: number;
  workspaceVersion: number;
  changedPaths?: string[];
  content?: ReactNode;
  header?: ReactNode;
  ariaLabel?: string;
}

export function CodeWorkspaceSidebar({ filesPlacement, refreshToken, workspaceVersion, changedPaths, content, header, ariaLabel }: CodeWorkspaceSidebarProps) {
  const { codeSidebarHidden } = useWorkspaceChrome();
  const [sidebarWidth, setSidebarWidth] = useState(() => clamp(readWidth(280), 200, 560));
  const [resizing, setResizing] = useState(false);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    if (resizing) return;
    try {
      localStorage.setItem(STORAGE_KEY, String(sidebarWidth));
    } catch {
      /* ignore */
    }
  }, [resizing, sidebarWidth]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const delta = filesPlacement === 'right' ? start.x - event.clientX : event.clientX - start.x;
      setSidebarWidth(clamp(start.width + delta, 200, 560));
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
  }, [filesPlacement, resizing]);

  const startResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragStartRef.current = { x: event.clientX, width: sidebarWidth };
      setResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [sidebarWidth],
  );

  const handleResizeKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Home') {
        event.preventDefault();
        setSidebarWidth(200);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        setSidebarWidth(560);
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const direction = filesPlacement === 'right' ? (event.key === 'ArrowLeft' ? 1 : -1) : event.key === 'ArrowRight' ? 1 : -1;
      setSidebarWidth((current) => clamp(current + direction * 16, 200, 560));
    },
    [filesPlacement],
  );

  return (
    <div
      className="lk-code-sidebar"
      style={{
        ...sidebarShellStyle,
        width: sidebarWidth,
        display: codeSidebarHidden ? 'none' : 'flex',
        borderRight: filesPlacement === 'left' ? '1px solid var(--lk-border)' : 0,
        borderLeft: filesPlacement === 'right' ? '1px solid var(--lk-border)' : 0,
        transition: resizing ? 'none' : 'width 0.2s ease',
      }}
    >
      {header}
      {content ?? (
        <CodeExplorerPanel ariaLabel={ariaLabel ?? 'Arquivos do projeto'} embedded>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <CodeExplorer refreshToken={refreshToken} workspaceVersion={workspaceVersion} changedPaths={changedPaths} />
          </div>
        </CodeExplorerPanel>
      )}
      <CodeSidebarFooter />

      {/* biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role. */}
      <div
        role="separator"
        tabIndex={0}
        aria-label="Redimensionar painel lateral"
        aria-orientation="vertical"
        aria-valuemin={200}
        aria-valuemax={560}
        aria-valuenow={sidebarWidth}
        aria-valuetext={`${sidebarWidth} pixels`}
        title="Arraste ou use as setas para redimensionar"
        onPointerDown={startResize}
        onKeyDown={handleResizeKeyDown}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          width: 8,
          ...(filesPlacement === 'right' ? { left: -4 } : { right: -4 }),
          border: 0,
          margin: 0,
          padding: 0,
          background: resizing
            ? 'linear-gradient(to right, transparent 3px, var(--lk-accent) 3px, var(--lk-accent) 5px, transparent 5px)'
            : 'linear-gradient(to right, transparent 3px, color-mix(in srgb, var(--lk-border-strong) 45%, transparent) 3px, color-mix(in srgb, var(--lk-border-strong) 45%, transparent) 4px, transparent 4px)',
          cursor: 'col-resize',
          zIndex: 3,
        }}
      />
    </div>
  );
}
