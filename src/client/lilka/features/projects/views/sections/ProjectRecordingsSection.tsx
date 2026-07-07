import { type CSSProperties, useEffect, useState, useSyncExternalStore } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { getElectronAPI, isElectron } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import { HarnessSection } from '../../components/HarnessSection';
import { RecordingPanel } from '../../components/RecordingPanel';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessRecordingCardStyle } from '../../harnessUiShared';
import { useSendRecordingToChat } from '../../hooks/useSendRecordingToChat';
import { getRecordingPlaybackUrl } from '../../recordingUrls';
import { globalRecordingSessionManager } from '../../state/globalRecordingSessionManager';

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
const metaRowStyle: CSSProperties = { display: 'flex', gap: 12, fontSize: 12, color: 'var(--lk-fg-3)', flexWrap: 'wrap' };
const sourcesRowStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap' };
const sourceChipStyle: CSSProperties = { fontSize: 11, padding: '2px 8px', borderRadius: 999, background: 'var(--lk-bg-3)', color: 'var(--lk-fg-2)' };
const actionsRowStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' };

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

function directoryOf(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx > 0 ? filePath.slice(0, idx) : filePath;
}

export function ProjectRecordingsSection() {
  const { projectId } = useActiveProject();
  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId });
  const deleteMutation = trpc.recordingRouter.deleteRecording.useMutation({ onSuccess: () => recordingsQuery.refetch() });
  const sendToChat = useSendRecordingToChat();
  const [sessions, setSessions] = useState<string[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const managerVersion = useSyncExternalStore(
    (listener) => globalRecordingSessionManager.subscribe(listener),
    () => globalRecordingSessionManager.getVersion(),
    () => 0,
  );

  const recordings = recordingsQuery.data ?? [];

  // biome-ignore lint/correctness/useExhaustiveDependencies: managerVersion intentionally triggers re-sync from the external store
  useEffect(() => {
    const activeIds = globalRecordingSessionManager
      .getActiveSnapshots()
      .filter((snapshot) => snapshot.projectId === projectId)
      .map((snapshot) => snapshot.id);
    if (activeIds.length === 0) return;
    setSessions((current) => {
      const merged = new Set([...current, ...activeIds]);
      return [...merged];
    });
  }, [managerVersion, projectId]);

  const addSession = () => setSessions((s) => [...s, globalRecordingSessionManager.createSession(projectId)]);
  const removeSession = (id: string) => {
    globalRecordingSessionManager.removeSession(id);
    setSessions((s) => s.filter((sid) => sid !== id));
  };

  const handleSaved = (sessionKey: string) => (recordingId: string) => {
    removeSession(sessionKey);
    setPlayingId(recordingId);
  };

  const openFolder = (filePath: string) => {
    void getElectronAPI()?.openPath?.(directoryOf(filePath));
  };

  return (
    <HarnessSection
      id="harness-recordings"
      icon="PlayO"
      title="Gravações"
      description="Cada sessão gera um vídeo. Inicie várias sessões para gravar telas diferentes em paralelo."
      actions={
        <Button variant="outline" size="sm" onClick={addSession}>
          <Icon name="Plus" size="sm" /> Nova gravação
        </Button>
      }
    >
      {sessions.map((id) => (
        <RecordingPanel key={id} sessionId={id} projectId={projectId} onRemove={() => removeSession(id)} onSaved={handleSaved(id)} />
      ))}

      {recordings.length > 0 ? (
        <div style={harnessEntityGridStyle}>
          {recordings.map((rec) => {
            const playbackUrl = getRecordingPlaybackUrl(projectId, rec.filename);
            return (
              <div key={rec.id} style={harnessRecordingCardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={cardTitleStyle} title={rec.name}>
                    {rec.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate({ id: rec.id })}
                    title="Excluir"
                    aria-label={`Excluir gravação ${rec.name}`}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-err)' }}
                  >
                    <Icon name="Trash" size="sm" />
                  </button>
                </div>

                <div style={metaRowStyle}>
                  <span>
                    <Icon name="Clock" size="sm" /> {formatDuration(rec.durationMs)}
                  </span>
                  <span>
                    <Icon name="HardDrive" size="sm" /> {formatSize(rec.fileSize)}
                  </span>
                  <span>{new Date(rec.createdAt).toLocaleString()}</span>
                </div>

                {rec.sources && rec.sources.length > 0 && (
                  <div style={sourcesRowStyle}>
                    {rec.sources.map((source, idx) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: read-only static list; labels may repeat across inputs
                      <span key={`${source.type}-${source.label}-${idx}`} style={sourceChipStyle}>
                        {source.type === 'display' ? '🖥' : '🎤'} {source.label}
                      </span>
                    ))}
                  </div>
                )}

                {playingId === rec.id && (
                  <video
                    key={playbackUrl}
                    controls
                    autoPlay
                    preload="metadata"
                    src={playbackUrl}
                    style={{ width: '100%', borderRadius: 6, background: '#000' }}
                  >
                    <track kind="captions" />
                  </video>
                )}

                <div style={actionsRowStyle}>
                  <Button variant={playingId === rec.id ? 'secondary' : 'outline'} size="sm" onClick={() => setPlayingId(playingId === rec.id ? null : rec.id)}>
                    <Icon name={playingId === rec.id ? 'Stop' : 'PlayO'} size="sm" /> {playingId === rec.id ? 'Fechar' : 'Assistir'}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void sendToChat(rec)}>
                    <Icon name="Chat" size="sm" /> Enviar ao chat
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <a href={playbackUrl} download={`${rec.name}.webm`}>
                      <Icon name="Download" size="sm" /> Baixar
                    </a>
                  </Button>
                  {isElectron() && (
                    <Button variant="outline" size="sm" onClick={() => openFolder(rec.filePath)}>
                      <Icon name="FolderOpen" size="sm" /> Abrir pasta
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : sessions.length === 0 ? (
        <EmptyState
          icon="PlayO"
          title="Nenhuma gravação"
          description="Inicie uma nova sessão para capturar sua tela e microfones."
          actions={[{ label: 'Nova gravação', variant: 'primary', onClick: addSession }]}
          density="inline"
        />
      ) : null}
    </HarnessSection>
  );
}
