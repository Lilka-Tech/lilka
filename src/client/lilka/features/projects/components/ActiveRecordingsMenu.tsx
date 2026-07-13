import { type CSSProperties, useMemo, useSyncExternalStore } from 'react';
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

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '8px 12px 4px',
};

const sectionTitleStyle: CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: 'var(--lk-fg-3)',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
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

const newRecordingButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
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
  padding: '8px 12px',
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

/** Live recording state + helpers, shared by the project switcher dropdown. */
export function useActiveRecordings() {
  useRecordingManagerVersion();
  const activeSnapshots = globalRecordingSessionManager.getActiveSnapshots();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 60_000 });

  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, project.name);
    }
    return map;
  }, [projectsQuery.data]);

  const openNewRecording = () => {
    window.dispatchEvent(new CustomEvent(OPEN_RECORDING_MODAL_EVENT));
  };

  return { activeSnapshots, projectNames, openNewRecording };
}

/**
 * Embeddable "Gravações" section (rows + new-recording action) meant to render
 * inside the project switcher dropdown menu. No outer panel wrapper of its own.
 */
export function RecordingsMenuSection({ onNavigate }: { onNavigate?: () => void }) {
  const { activeSnapshots, projectNames, openNewRecording } = useActiveRecordings();
  const navigate = useNavigate();

  return (
    <div>
      <div style={sectionHeaderStyle}>
        <span style={sectionTitleStyle}>Gravações</span>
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
                  onClick={() => {
                    navigate(projectWorkspacePath(snapshot.projectId, 'harness'));
                    onNavigate?.();
                  }}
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
        onClick={() => {
          openNewRecording();
          onNavigate?.();
        }}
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
