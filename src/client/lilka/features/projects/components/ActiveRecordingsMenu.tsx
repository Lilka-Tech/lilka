import { type CSSProperties, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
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
  position: 'absolute',
  top: 'calc(100% + 6px)',
  right: 0,
  width: 'min(340px, calc(100vw - 24px))',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-3)',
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
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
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

interface ActiveRecordingsMenuProps {
  variant?: 'titlebar' | 'floating';
}

function RecordingsPanel({
  activeSnapshots,
  projectNames,
  panelPositionStyle,
}: {
  activeSnapshots: ReturnType<typeof globalRecordingSessionManager.getActiveSnapshots>;
  projectNames: Map<string, string>;
  panelPositionStyle: CSSProperties;
}) {
  const navigate = useNavigate();

  return (
    <div style={{ ...panelStyle, ...panelPositionStyle }} role="menu" aria-label="Gravações em andamento">
      <div style={headerStyle}>Gravações em andamento</div>
      {activeSnapshots.map((snapshot) => {
        const projectName = projectNames.get(snapshot.projectId) ?? 'Projeto';
        const isSaving = snapshot.state === 'saving';
        const isPaused = snapshot.state === 'paused';

        return (
          <div key={snapshot.id} style={rowStyle}>
            <div style={metaStyle}>
              <button
                type="button"
                onClick={() => navigate(projectWorkspacePath(snapshot.projectId, 'settings'))}
                style={{ ...projectStyle, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                title={`Abrir gravações de ${projectName}`}
              >
                {projectName}
              </button>
              <div style={detailStyle}>
                <span>{isSaving ? 'Salvando…' : isPaused ? 'Pausada' : 'Gravando'}</span>
                {!isSaving ? <span style={{ fontFamily: 'monospace' }}>{formatDuration(snapshot.elapsedMs)}</span> : null}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{snapshot.label}</span>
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
                      isPaused
                        ? globalRecordingSessionManager.resumeRecording(snapshot.id)
                        : globalRecordingSessionManager.pauseRecording(snapshot.id)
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
      })}
    </div>
  );
}

export function ActiveRecordingsMenu({ variant = 'titlebar' }: ActiveRecordingsMenuProps) {
  useRecordingManagerVersion();
  const activeSnapshots = globalRecordingSessionManager.getActiveSnapshots();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, {
    enabled: activeSnapshots.length > 0,
    staleTime: 60_000,
  });

  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, project.name);
    }
    return map;
  }, [projectsQuery.data]);

  if (activeSnapshots.length === 0) return null;

  if (variant === 'floating') {
    return (
      <div style={floatingWrapStyle}>
        <details style={{ position: 'relative' }}>
          <summary
            style={{
              listStyle: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              borderRadius: 999,
              border: '1px solid rgba(239, 68, 68, 0.45)',
              background: 'rgba(239, 68, 68, 0.1)',
              color: '#ef4444',
              fontSize: 12,
              fontWeight: 650,
              cursor: 'pointer',
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
            {activeSnapshots.length} gravação(ões)
          </summary>
          <RecordingsPanel activeSnapshots={activeSnapshots} projectNames={projectNames} panelPositionStyle={{ position: 'absolute', top: 'calc(100% + 8px)', right: 0 }} />
        </details>
      </div>
    );
  }

  return <TitlebarRecordingsDropdown activeSnapshots={activeSnapshots} projectNames={projectNames} />;
}

function TitlebarRecordingsDropdown({
  activeSnapshots,
  projectNames,
}: {
  activeSnapshots: ReturnType<typeof globalRecordingSessionManager.getActiveSnapshots>;
  projectNames: Map<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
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

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <Tooltip label="Gravações em andamento">
        <button
          className="lk-electron-titlebar__item"
          type="button"
          aria-label="Gravações em andamento"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          onMouseDown={(event) => event.preventDefault()}
        >
          <span className="lk-electron-titlebar__icon-wrap">
            <Icon name="Film" size="sm" style={{ width: 14, height: 14 }} />
            <span style={badgeStyle}>{activeSnapshots.length}</span>
          </span>
        </button>
      </Tooltip>
      {open ? (
        <RecordingsPanel
          activeSnapshots={activeSnapshots}
          projectNames={projectNames}
          panelPositionStyle={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0 }}
        />
      ) : null}
    </div>
  );
}

export function useActiveRecordingSnapshots() {
  useRecordingManagerVersion();
  return globalRecordingSessionManager.getActiveSnapshots();
}
