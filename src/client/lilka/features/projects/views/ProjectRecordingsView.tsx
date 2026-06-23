import { type CSSProperties, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { useRecordingSession } from '../hooks/useRecordingSession';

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

function RecordingPanel({ projectId, onRemove }: { projectId: string; onRemove: () => void }) {
  const { state, elapsedMs, activeSources, addDisplaySource, setAudioDevice, startRecording, stopRecording } = useRecordingSession(projectId);
  const { audioDevices } = useMediaDevices();

  return (
    <div style={panelStyle}>
      <div style={panelHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {state === 'recording' && <span style={pulseStyle} />}
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>
            {state === 'recording' ? 'Recording' : state === 'saving' ? 'Saving...' : 'New Session'}
          </span>
          {state === 'recording' && <span style={timerStyle}>{formatDuration(elapsedMs)}</span>}
        </div>
        <button type="button" onClick={onRemove} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-fg-3)' }}>
          <Icon name="X" size="sm" />
        </button>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button variant="outline" size="sm" onClick={addDisplaySource} disabled={state === 'saving'}>
          Add Screen
        </Button>
        <select style={selectStyle} onChange={(e) => setAudioDevice(e.target.value || null)} disabled={state === 'saving'}>
          <option value="">No microphone</option>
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
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'currentColor', marginRight: 6 }} /> Record
          </Button>
        ) : state === 'recording' ? (
          <Button variant="outline" size="sm" onClick={stopRecording}>
            <span style={{ width: 10, height: 10, background: 'currentColor', marginRight: 6 }} /> Stop
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function ProjectRecordingsView() {
  const { projectId } = useActiveProject();
  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId });
  const deleteMutation = trpc.recordingRouter.deleteRecording.useMutation({ onSuccess: () => recordingsQuery.refetch() });
  const [sessions, setSessions] = useState<string[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const recordings = recordingsQuery.data ?? [];

  const addSession = () => setSessions((s) => [...s, crypto.randomUUID()]);
  const removeSession = (id: string) => setSessions((s) => s.filter((sid) => sid !== id));

  return (
    <div style={bodyStyle}>
      <div style={headerStyle}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--lk-fg)' }}>Recordings</h2>
        <Button variant="outline" size="sm" onClick={addSession}>
          <Icon name="Plus" size="sm" /> New Recording
        </Button>
      </div>

      {sessions.map((id) => (
        <RecordingPanel key={id} projectId={projectId} onRemove={() => removeSession(id)} />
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
                  >
                    <Icon name="PlayO" size="sm" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate({ id: rec.id })}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-err)' }}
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
              {playingId === rec.id && (
                <video controls autoPlay src={`/api/recordings/${projectId}/${rec.filename}`} style={{ width: '100%', borderRadius: 4, marginTop: 4 }}>
                  <track kind="captions" />
                </video>
              )}
            </div>
          ))}
        </div>
      ) : sessions.length === 0 ? (
        <EmptyState
          icon="PlayO"
          title="No Recordings"
          description="Start a new recording session to capture your screen."
          actions={[{ label: 'New Recording', variant: 'primary', onClick: addSession }]}
          density="fill"
        />
      ) : null}

      <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>
    </div>
  );
}
