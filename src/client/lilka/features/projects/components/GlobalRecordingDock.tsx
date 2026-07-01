import { type CSSProperties, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';
import { useActiveRecordingSnapshots, useRecordingSessions } from '../contexts/RecordingSessionsContext';
import { projectWorkspacePath } from '../projectWorkspaceStorage';

const dockStyle: CSSProperties = {
  position: 'fixed',
  right: 16,
  bottom: 16,
  zIndex: 85,
  width: 'min(360px, calc(100vw - 32px))',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
  overflow: 'hidden',
};

const collapsedStyle: CSSProperties = {
  ...dockStyle,
  width: 'auto',
  maxWidth: 'min(360px, calc(100vw - 32px))',
  cursor: 'pointer',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  borderBottom: '1px solid color-mix(in oklab, var(--lk-border) 70%, transparent)',
};

const pulseStyle: CSSProperties = {
  width: 8,
  height: 8,
  borderRadius: '50%',
  background: '#ef4444',
  flexShrink: 0,
  animation: 'lk-recording-pulse 1s infinite',
};

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? `${h}:` : ''}${(m % 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

function stateLabel(state: 'recording' | 'saving') {
  return state === 'recording' ? 'Gravando' : 'Salvando';
}

export function GlobalRecordingDock() {
  const navigate = useNavigate();
  const { stopRecording } = useRecordingSessions();
  const activeSnapshots = useActiveRecordingSnapshots();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, {
    enabled: activeSnapshots.length > 0,
    staleTime: 60_000,
  });
  const [expanded, setExpanded] = useState(true);

  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, project.name);
    }
    return map;
  }, [projectsQuery.data]);

  if (activeSnapshots.length === 0) return null;

  if (!expanded) {
    return (
      <>
        <button
          type="button"
          style={collapsedStyle}
          onClick={() => setExpanded(true)}
          aria-label="Expandir painel de gravações ativas"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px' }}>
            <span style={pulseStyle} />
            <span style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--lk-fg)' }}>
              {activeSnapshots.length} gravação(ões) ativa(s)
            </span>
            <Icon name="Chev" size="sm" style={{ color: 'var(--lk-fg-3)', transform: 'rotate(180deg)' }} />
          </div>
        </button>
        <style>{`@keyframes lk-recording-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>
      </>
    );
  }

  return (
    <>
      <section style={dockStyle} aria-label="Gravações ativas">
        <div style={headerStyle}>
          <span style={pulseStyle} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)' }}>Gravações ativas</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Continuam em background ao trocar de tela</div>
          </div>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Minimizar painel"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-fg-3)', padding: 4 }}
          >
            <Icon name="Chev" size="sm" />
          </button>
        </div>

        {activeSnapshots.map((snapshot) => {
          const projectName = projectNames.get(snapshot.projectId) ?? 'Projeto';
          const isSaving = snapshot.state === 'saving';

          return (
            <div key={snapshot.id} style={rowStyle}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {projectName}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                  <span>{stateLabel(isSaving ? 'saving' : 'recording')}</span>
                  {!isSaving ? <span style={{ fontFamily: 'monospace' }}>{formatDuration(snapshot.elapsedMs)}</span> : null}
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate(projectWorkspacePath(snapshot.projectId, 'recordings'))}
                aria-label={`Abrir gravações de ${projectName}`}
              >
                Abrir
              </Button>
              <Button
                variant="default"
                size="sm"
                disabled={isSaving}
                onClick={() => void stopRecording(snapshot.id)}
                aria-label={isSaving ? 'Aguardando salvamento' : `Parar gravação de ${projectName}`}
              >
                Parar
              </Button>
            </div>
          );
        })}
      </section>
      <style>{`@keyframes lk-recording-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>
    </>
  );
}
