import { type CSSProperties, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { FolderBrowser } from '@/client/lilka/features/code/components/organisms/FolderBrowser/FolderBrowser';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useActiveRecordingsElsewhere, useProjectRecordingSessions, useRecordingSession } from '../contexts/RecordingSessionsContext';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { useProjectWorkspaceRoot } from '../hooks/useProjectWorkspaceRoot';
import { getRecordingPlaybackUrl } from '../recordingUrls';

const bodyStyle: CSSProperties = { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 16, padding: 16 };
const headerStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between' };
const panelStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  background: 'var(--lk-bg-2)',
};
const panelHeaderStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' };
const sourcesStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12, color: 'var(--lk-fg-2)' };
const gridStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 };
const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  padding: 12,
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};
const timerStyle: CSSProperties = { fontFamily: 'monospace', fontSize: 13, color: 'var(--lk-fg-2)' };
const pulseStyle: CSSProperties = { width: 8, height: 8, borderRadius: '50%', background: '#ef4444', animation: 'pulse 1s infinite' };
const selectStyle: CSSProperties = {
  fontSize: 12,
  padding: '4px 8px',
  borderRadius: 4,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
};
const folderBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  padding: '10px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
  fontSize: 12,
};

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? `${h}:` : ''}${(m % 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function folderLabel(path: string) {
  if (!path) return 'Nenhuma pasta vinculada';
  const parts = path.replace(/\/+$/, '').split('/');
  return parts[parts.length - 1] || path;
}

function RecordingPanel({ sessionId }: { sessionId: string }) {
  const { state, elapsedMs, activeSources, error, addDisplaySource, setAudioDevice, startRecording, stopRecording, removeSession } =
    useRecordingSession(sessionId);
  const { audioDevices } = useMediaDevices();
  const canRemove = state === 'idle' || state === 'error';

  return (
    <div style={panelStyle}>
      <div style={panelHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {state === 'recording' && <span style={pulseStyle} />}
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>
            {state === 'recording' ? 'Gravando' : state === 'saving' ? 'Salvando...' : 'Nova sessão'}
          </span>
          {state === 'recording' && <span style={timerStyle}>{formatDuration(elapsedMs)}</span>}
        </div>
        <button
          type="button"
          onClick={removeSession}
          disabled={!canRemove}
          title={canRemove ? 'Remover sessão' : 'Pare a gravação antes de remover'}
          style={{
            background: 'none',
            border: 'none',
            cursor: canRemove ? 'pointer' : 'not-allowed',
            color: canRemove ? 'var(--lk-fg-3)' : 'var(--lk-fg-4)',
            opacity: canRemove ? 1 : 0.5,
          }}
        >
          <Icon name="X" size="sm" />
        </button>
      </div>
      {error ? <div style={{ fontSize: 12, color: 'var(--lk-err)' }}>{error}</div> : null}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button variant="outline" size="sm" onClick={() => void addDisplaySource()} disabled={state === 'saving'}>
          Adicionar tela
        </Button>
        <select style={selectStyle} onChange={(e) => void setAudioDevice(e.target.value || null)} disabled={state === 'saving'}>
          <option value="">Sem microfone</option>
          {audioDevices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `Mic ${d.deviceId.slice(0, 6)}`}
            </option>
          ))}
        </select>
      </div>
      {activeSources.length > 0 && (
        <div style={sourcesStyle}>
          {activeSources.map((s) => (
            <span key={`${s.type}-${s.label}`} style={{ padding: '2px 6px', background: 'var(--lk-bg-3)', borderRadius: 4 }}>
              {s.type === 'display' ? '🖥' : '🎤'} {s.label}
            </span>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        {state === 'idle' || state === 'error' ? (
          <Button variant="destructive" size="sm" onClick={startRecording} disabled={activeSources.length === 0}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'currentColor', marginRight: 6 }} /> Gravar
          </Button>
        ) : state === 'recording' ? (
          <Button variant="outline" size="sm" onClick={() => void stopRecording()}>
            <span style={{ width: 10, height: 10, background: 'currentColor', marginRight: 6 }} /> Parar
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function RecordingPlayer({ projectId, filename }: { projectId: string; filename: string }) {
  const src = getRecordingPlaybackUrl(projectId, filename);
  return (
    <video controls autoPlay preload="metadata" src={src} style={{ width: '100%', borderRadius: 4, marginTop: 4 }}>
      <track kind="captions" />
    </video>
  );
}

export function ProjectRecordingsView() {
  const { projectId, project } = useActiveProject();
  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId });
  const deleteMutation = trpc.recordingRouter.deleteRecording.useMutation({ onSuccess: () => recordingsQuery.refetch() });
  const { snapshots, createSession } = useProjectRecordingSessions(projectId);
  const otherActiveRecordings = useActiveRecordingsElsewhere(projectId);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [folderBrowserOpen, setFolderBrowserOpen] = useState(false);
  const { workspaceRoot, isResolving, saveWorkspaceRoot } = useProjectWorkspaceRoot(projectId);

  const recordings = recordingsQuery.data ?? [];
  const sessionIds = snapshots.map((snapshot) => snapshot.id);

  const addSession = () => {
    createSession(projectId);
  };

  const handleSelectFolder = (path: string) => {
    void saveWorkspaceRoot(path).finally(() => setFolderBrowserOpen(false));
  };

  return (
    <div style={bodyStyle}>
      {folderBrowserOpen && !workspaceRoot ? (
        <FolderBrowser
          title="Vincular pasta do projeto"
          description="Escolha a pasta local deste projeto. Depois de vinculada, a navegação ficará restrita a ela."
          confirmLabel="Vincular pasta"
          initialPath={workspaceRoot || undefined}
          onSelect={handleSelectFolder}
          onCancel={() => setFolderBrowserOpen(false)}
        />
      ) : null}

      <div style={headerStyle}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--lk-fg)' }}>Gravações</h2>
        <Button variant="outline" size="sm" onClick={addSession}>
          <Icon name="Plus" size="sm" /> Nova gravação
        </Button>
      </div>

      <div style={folderBarStyle}>
        <Icon name="FolderOpen" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: 'var(--lk-fg)' }}>Pasta do projeto</div>
          <div style={{ color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={workspaceRoot || undefined}>
            {isResolving
              ? 'Normalizando caminho da pasta...'
              : workspaceRoot
                ? `${folderLabel(workspaceRoot)} · ${workspaceRoot}`
                : 'Vincule a pasta local deste projeto antes de gravar.'}
          </div>
        </div>
        {!workspaceRoot ? (
          <Button variant="outline" size="sm" onClick={() => setFolderBrowserOpen(true)} disabled={isResolving}>
            Selecionar pasta
          </Button>
        ) : null}
      </div>

      {otherActiveRecordings.length > 0 ? (
        <div style={{ ...folderBarStyle, borderColor: 'color-mix(in oklab, var(--lk-accent) 35%, var(--lk-border))' }}>
          <span style={pulseStyle} />
          <span style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>
            {otherActiveRecordings.length} gravação(ões) ativa(s) em outro(s) projeto(s). Você pode continuar navegando — elas seguem em background.
          </span>
        </div>
      ) : null}

      {sessionIds.map((id) => (
        <RecordingPanel key={id} sessionId={id} />
      ))}

      {recordings.length > 0 ? (
        <div style={gridStyle}>
          {recordings.map((rec) => (
            <div key={rec.id} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{rec.name}</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => setPlayingId(playingId === rec.id ? null : rec.id)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-accent)' }}
                    aria-label={playingId === rec.id ? 'Fechar player' : 'Reproduzir gravação'}
                  >
                    <Icon name={playingId === rec.id ? 'X' : 'PlayO'} size="sm" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate({ id: rec.id })}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-err)' }}
                    aria-label="Excluir gravação"
                  >
                    <Icon name="Trash" size="sm" />
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'var(--lk-fg-3)' }}>
                <span>{formatDuration(rec.durationMs)}</span>
                <span>{formatSize(rec.fileSize)}</span>
                <span>{new Date(rec.createdAt).toLocaleDateString()}</span>
              </div>
              {playingId === rec.id ? <RecordingPlayer projectId={projectId} filename={rec.filename} /> : null}
            </div>
          ))}
        </div>
      ) : sessionIds.length === 0 ? (
        <EmptyState
          icon="PlayO"
          title="Nenhuma gravação"
          description={`Inicie uma sessão para capturar a tela do projeto ${project?.name ?? ''}.`}
          actions={[{ label: 'Nova gravação', variant: 'primary', onClick: addSession }]}
          density="fill"
        />
      ) : null}

      <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>
    </div>
  );
}
