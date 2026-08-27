import { type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { CodeSidebarFooter } from '@/client/lilka/features/code/components/molecules/CodeSidebarFooter';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { CodeExplorerPanel } from '@/client/lilka/features/code/components/organisms/CodeExplorerPanel';
import { CoworkChangesPanel } from '@/client/lilka/features/code/components/organisms/CoworkChangesPanel/CoworkChangesPanel';
import { useCoworkWorkspace } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { useProjectFileOverlay } from '@/client/lilka/features/code/hooks/useProjectFileOverlay';
import { overlayEntriesForNormalizedPath, overlayEntryToOpenTarget } from '@/client/lilka/features/code/utils/projectFileOverlay';
import type { ProjectScope } from '@/client/lilka/features/projects/types';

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

const tabBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '0 8px',
  borderBottom: '1px solid var(--lk-border)',
  flexShrink: 0,
  minHeight: 34,
  height: 34,
  boxSizing: 'border-box',
  background: 'var(--lk-bg-2)',
};

const tabButtonStyle: CSSProperties = {
  flex: 1,
  height: 26,
  minHeight: 26,
  padding: '0 8px',
  border: 'none',
  borderRadius: 5,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  fontSize: 11,
  fontWeight: 600,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  boxSizing: 'border-box',
  boxShadow: 'none',
  appearance: 'none',
  WebkitAppearance: 'none',
};

const activeTabButtonStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  boxShadow: 'none',
};

const countBadgeStyle: CSSProperties = {
  minWidth: 14,
  height: 14,
  padding: '0 3px',
  borderRadius: 999,
  background: 'color-mix(in oklab, var(--lk-info) 18%, var(--lk-panel))',
  color: 'var(--lk-info)',
  fontSize: 10,
  fontWeight: 700,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

export interface CodeWorkspaceSidebarProps {
  projectScope: ProjectScope;
  filesPlacement: 'left' | 'right';
  refreshToken: number;
  workspaceVersion: number;
  changedPaths?: string[];
}

export function CodeWorkspaceSidebar({ projectScope, filesPlacement, refreshToken, workspaceVersion, changedPaths }: CodeWorkspaceSidebarProps) {
  const { codeSidebarHidden, codeSidebarTab, setCodeSidebarTab } = useWorkspaceChrome();
  const cowork = useCoworkWorkspace();
  const { openFile } = useEditor();
  const { projectRoot } = useProject();
  const supportsConversationChanges = projectScope.project.supportsConversationChanges;
  const [sidebarWidth, setSidebarWidth] = useState(() => clamp(readWidth(280), 200, 560));
  const [resizing, setResizing] = useState(false);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

  const { overlayEntries, conflicts, pendingScopes, isLoading, uniqueChangePathCount } = useProjectFileOverlay(
    projectScope.projectId,
    projectRoot,
    supportsConversationChanges && Boolean(projectScope.projectId),
  );

  const conflictPaths = useMemo(() => new Set(conflicts.map((conflict) => conflict.normalizedPath)), [conflicts]);
  const changesCount = uniqueChangePathCount;
  const showChangesBadge = changesCount > 0 || (isLoading && pendingScopes.length > 0);

  useEffect(() => {
    if (!supportsConversationChanges && codeSidebarTab === 'changes') {
      setCodeSidebarTab('files');
    }
  }, [codeSidebarTab, setCodeSidebarTab, supportsConversationChanges]);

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
      {supportsConversationChanges ? (
        <div role="tablist" aria-label="Painel do workspace" style={tabBarStyle}>
          <button
            type="button"
            role="tab"
            aria-selected={codeSidebarTab === 'files'}
            style={{ ...tabButtonStyle, ...(codeSidebarTab === 'files' ? activeTabButtonStyle : {}) }}
            onClick={() => setCodeSidebarTab('files')}
          >
            Arquivos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={codeSidebarTab === 'changes'}
            style={{ ...tabButtonStyle, ...(codeSidebarTab === 'changes' ? activeTabButtonStyle : {}) }}
            onClick={() => setCodeSidebarTab('changes')}
          >
            Alterações
            {showChangesBadge ? <span style={countBadgeStyle}>{isLoading && changesCount === 0 ? '…' : changesCount}</span> : null}
          </button>
        </div>
      ) : null}

      {!supportsConversationChanges || codeSidebarTab === 'files' ? (
        <CodeExplorerPanel ariaLabel="Arquivos do projeto" embedded>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <CodeExplorer
              refreshToken={refreshToken}
              workspaceVersion={workspaceVersion}
              changedPaths={changedPaths}
              overlayEntries={overlayEntries}
              conflictPaths={conflictPaths}
              activeScopeId={cowork?.activeScopeId ?? null}
              onRegisterFileBinding={(target) => {
                if (!target) return;
                cowork?.registerFileBinding(target);
                cowork?.focusChangeFile(target.normalizedPath);
              }}
              onFocusChangeFile={(path) => {
                cowork?.focusChangeFile(path);
              }}
              onAgentChangeSelect={({ path, scopeId }) => {
                if (scopeId) cowork?.setActiveScopeId(scopeId);
                cowork?.focusChangeFile(path);
                const matches = overlayEntriesForNormalizedPath(overlayEntries, path);
                const entry = (scopeId ? matches.find((item) => item.scopeId === scopeId) : null) ?? matches[0];
                if (!entry) return;
                cowork?.registerFileBinding(overlayEntryToOpenTarget(entry));
                openFile(entry.displayAbsolutePath);
              }}
            />
            <CodeSidebarFooter />
          </div>
        </CodeExplorerPanel>
      ) : (
        <CoworkChangesPanel projectId={projectScope.projectId} pendingScopes={pendingScopes} conflicts={conflicts} overlayEntries={overlayEntries} />
      )}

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
