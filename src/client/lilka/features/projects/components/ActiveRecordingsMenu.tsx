import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar';
import { trpc } from '@/client/lilka/service';
import { projectWorkspacePath } from '../projectWorkspaceStorage';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';

function useRecordingManagerVersion() {
  return useSyncExternalStore(
    (listener) => globalRecordingSessionManager.subscribe(listener),
    () => globalRecordingSessionManager.getVersion(),
    () => 0,
  );
}

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? `${h}:` : ''}${(m % 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

const panelStyle: CSSProperties = {
  width: 'min(360px, calc(100vw - 24px))',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
  overflow: 'hidden',
  zIndex: 140,
};

const floatingWrapStyle: CSSProperties = {
  position: 'fixed',
  top: 16,
  right: 16,
  zIndex: 130,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
};

const headerTitleStyle: CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  borderBottom: '1px solid color-mix(in oklab, var(--lk-border) 70%, transparent)',
};

const metaStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const projectStyle: CSSProperties = {
  fontSize: 12.5,
  fontWeight: 650,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const detailStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const iconButtonStyle: CSSProperties = {
  width: 24,
  height: 24,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  padding: 0,
};

const stopButtonStyle: CSSProperties = {
  ...iconButtonStyle,
  color: '#ef4444',
  borderColor: 'color-mix(in oklab, #ef4444 35%, var(--lk-border))',
};

const badgeStyle: CSSProperties = {
  position: 'absolute',
  top: -4,
  right: -4,
  minWidth: 14,
  height: 14,
  padding: '0 3px',
  borderRadius: 999,
  background: '#ef4444',
  color: '#fff',
  fontSize: 9,
  fontWeight: 700,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const newRecordingButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-accent)',
  fontSize: 12.5,
  fontWeight: 650,
  cursor: 'pointer',
  textAlign: 'left',
  transition: 'background 100ms ease',
};

const emptyStyle: CSSProperties = {
  padding: '16px 12px',
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  textAlign: 'center',
};

interface ActiveRecordingsMenuProps {
  variant?: 'titlebar' | 'floating';
}

function RecordingsDropdownContent({
  activeSnapshots,
  projectNames,
  onNewRecording,
}: {
  activeSnapshots: ReturnType<typeof globalRecordingSessionManager.getActiveSnapshots>;
  projectNames: Map<string, string>;
  onNewRecording: () => void;
}) {
  const navigate = useNavigate();

  return (
    <div style={panelStyle} role="menu" aria-label="Gravações">
      <div style={headerStyle}>
        <span style={headerTitleStyle}>Gravações</span>
        {activeSnapshots.length > 0 ? <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{activeSnapshots.length} ativa(s)</span> : null}
      </div>

      {activeSnapshots.length === 0 ? (
        <div style={emptyStyle}>Nenhuma gravação em andamento.</div>
      ) : (
        activeSnapshots.map((snapshot) => {
          const projectName = projectNames.get(snapshot.projectId) ?? 'Projeto';
          const isSaving = snapshot.state === 'saving';
          const isPaused = snapshot.state === 'paused';

          return (
            <div key={snapshot.id} style={rowStyle}>
              <div style={metaStyle}>
                <button
                  type="button"
                  onClick={() => navigate(projectWorkspacePath(snapshot.projectId, 'harness'))}
                  style={{ ...projectStyle, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                  title={`Abrir ${projectName}`}
                >
                  {projectName}
                </button>
                <div style={detailStyle}>
                  <span>{isSaving ? 'Salvando…' : isPaused ? 'Pausada' : 'Gravando'}</span>
                  {!isSaving ? <span style={{ fontFamily: 'monospace' }}>{formatDuration(snapshot.elapsedMs)}</span> : null}
                </div>
              </div>
              {!isSaving ? (
                <>
                  <Tooltip label={isPaused ? 'Retomar' : 'Pausar'}>
                    <button
                      type="button"
                      style={iconButtonStyle}
                      aria-label={isPaused ? `Retomar gravação de ${projectName}` : `Pausar gravação de ${projectName}`}
                      onClick={() =>
                        isPaused ? globalRecordingSessionManager.resumeRecording(snapshot.id) : globalRecordingSessionManager.pauseRecording(snapshot.id)
                      }
                    >
                      {isPaused ? (
                        <Icon name="PlayO" size="sm" style={{ width: 12, height: 12 }} />
                      ) : (
                        <span style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
                          <span style={{ width: 2, height: 10, background: 'currentColor', borderRadius: 1 }} />
                          <span style={{ width: 2, height: 10, background: 'currentColor', borderRadius: 1 }} />
                        </span>
                      )}
                    </button>
                  </Tooltip>
                  <Tooltip label="Finalizar">
                    <button
                      type="button"
                      style={stopButtonStyle}
                      aria-label={`Finalizar gravação de ${projectName}`}
                      onClick={() => void globalRecordingSessionManager.stopRecording(snapshot.id)}
                    >
                      <Icon name="Square" size="sm" style={{ width: 11, height: 11 }} />
                    </button>
                  </Tooltip>
                </>
              ) : null}
            </div>
          );
        })
      )}

      <button
        type="button"
        style={newRecordingButtonStyle}
        onClick={onNewRecording}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'var(--lk-bg-2)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent';
        }}
      >
        <Icon name="Plus" size="sm" />
        Nova gravação
      </button>
    </div>
  );
}

export function ActiveRecordingsMenu({ variant = 'titlebar' }: ActiveRecordingsMenuProps) {
  useRecordingManagerVersion();
  const activeSnapshots = globalRecordingSessionManager.getActiveSnapshots();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 60_000 });
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, project.name);
    }
    return map;
  }, [projectsQuery.data]);

  const portalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (portalRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleNewRecording = () => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent(OPEN_RECORDING_MODAL_EVENT));
  };

  // Titlebar variant positioning — declared before any early return so hooks
  // always run in a stable order (Rules of Hooks).
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number } | null>(null);
  const openDropdown = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        // Ensure dropdown doesn't overflow the left edge of the viewport
        const left = Math.max(8, rect.left);
        setDropdownPos({ top: rect.bottom + 6, left });
      }
      return next;
    });
  }, []);

  if (variant === 'floating') {
    return (
      <div ref={containerRef} style={floatingWrapStyle}>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          style={{
            listStyle: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            borderRadius: 999,
            border: activeSnapshots.length > 0 ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid var(--lk-border)',
            background: activeSnapshots.length > 0 ? 'rgba(239, 68, 68, 0.1)' : 'var(--lk-panel)',
            color: activeSnapshots.length > 0 ? '#ef4444' : 'var(--lk-fg-2)',
            fontSize: 12,
            fontWeight: 650,
            cursor: 'pointer',
          }}
          aria-label="Gravações"
          aria-expanded={open}
        >
          <Icon name="Film" size="sm" style={{ width: 14, height: 14 }} />
          {activeSnapshots.length > 0 ? <span>{activeSnapshots.length}</span> : null}
        </button>
        {open ? <RecordingsDropdownContent activeSnapshots={activeSnapshots} projectNames={projectNames} onNewRecording={handleNewRecording} /> : null}
      </div>
    );
  }

  // Titlebar variant
  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <Tooltip label="Gravações">
        <button
          ref={triggerRef}
          className="lk-electron-titlebar__item"
          type="button"
          aria-label="Gravações"
          aria-expanded={open}
          onClick={openDropdown}
          onMouseDown={(event) => event.preventDefault()}
        >
          <span className="lk-electron-titlebar__icon-wrap">
            <Icon name="Film" size="sm" style={{ width: 14, height: 14 }} />
            {activeSnapshots.length > 0 ? <span style={badgeStyle}>{activeSnapshots.length}</span> : null}
          </span>
        </button>
      </Tooltip>
      {open && dropdownPos
        ? createPortal(
            <div ref={portalRef} style={{ position: 'fixed', top: dropdownPos.top, left: dropdownPos.left, zIndex: 9999 }}>
              <RecordingsDropdownContent activeSnapshots={activeSnapshots} projectNames={projectNames} onNewRecording={handleNewRecording} />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export function useActiveRecordingSnapshots() {
  useRecordingManagerVersion();
  return globalRecordingSessionManager.getActiveSnapshots();
}
