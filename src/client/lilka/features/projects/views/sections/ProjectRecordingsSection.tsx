import { type CSSProperties, useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EditorialPanel, EditorialScopeBar, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI, isElectron } from '@/client/lilka/lib/electron';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';
import { HarnessSection } from '../../components/HarnessSection';
import { RecordingPanel } from '../../components/RecordingPanel';
import { RecordingSetupModal } from '../../components/RecordingSetupModal';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import {
  harnessRecordingActionsStyle,
  harnessRecordingCardStyle,
  harnessRecordingGridStyle,
  harnessRecordingSecondaryActionsStyle,
  harnessScopeChipsStyle,
} from '../../harnessUiShared';
import { useSendRecordingToChat } from '../../hooks/useSendRecordingToChat';
import { getRecordingPlaybackUrl } from '../../recordingUrls';
import { globalRecordingSessionManager } from '../../state/globalRecordingSessionManager';

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  lineHeight: 1.35,
  overflowWrap: 'anywhere',
};
const metaRowStyle: CSSProperties = { display: 'flex', gap: 12, fontSize: 12, color: 'var(--lk-fg-3)', flexWrap: 'wrap' };
const sourcesRowStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap' };
const sourceChipStyle: CSSProperties = {
  fontSize: 11,
  padding: '2px 8px',
  borderRadius: 999,
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-2)',
  maxWidth: '100%',
  overflowWrap: 'anywhere',
};
const originStyle: CSSProperties = { fontSize: 12, color: 'var(--lk-fg-2)', lineHeight: 1.4, overflowWrap: 'anywhere' };
const originLabelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)', marginBottom: 2 };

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

function RecordingTranscriptDrawer({ recordingId, projectId, onSaved }: { recordingId: string; projectId: string; onSaved: () => void }) {
  const transcriptQuery = trpc.recordingRouter.getTranscript.useQuery({ id: recordingId, projectId });
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (transcriptQuery.data) {
      setDraft(transcriptQuery.data.content ?? '');
      setDirty(false);
    }
  }, [transcriptQuery.data]);

  const saveMutation = trpc.recordingRouter.saveTranscript.useMutation({
    onSuccess: () => {
      setDirty(false);
      setFeedback('transcript.md salvo.');
      void transcriptQuery.refetch();
      onSaved();
    },
  });

  if (transcriptQuery.isLoading) {
    return <InlineStatus compact>{uiText('projects.recordings.transcript.loading')}</InlineStatus>;
  }

  return (
    <EditorialPanel
      title={<span className={editorialStyles.mono}>{uiText('paths.transcriptMd')}</span>}
      badge={<Chip tone={dirty ? 'run' : 'ok'}>{dirty ? 'Alterado' : 'Salvo'}</Chip>}
      actions={
        <Button
          size="sm"
          variant="primary"
          disabled={!dirty || saveMutation.isPending}
          onClick={() => saveMutation.mutate({ id: recordingId, projectId, content: draft })}
        >
          <Icon name="Save" size="sm" /> {uiText('common.save')}
        </Button>
      }
    >
      <textarea
        className={cn(editorialStyles.textarea, editorialStyles.textareaMono)}
        aria-label={uiText('projects.recordings.transcript')}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setDirty(true);
          setFeedback(null);
        }}
        placeholder={uiText('projects.recordings.transcript.placeholder')}
      />
      {saveMutation.error ? (
        <InlineStatus tone="error" compact>
          {saveMutation.error.message}
        </InlineStatus>
      ) : feedback ? (
        <InlineStatus tone="success" compact>
          {feedback}
        </InlineStatus>
      ) : null}
    </EditorialPanel>
  );
}

export function ProjectRecordingsSection({ embedded = false }: { embedded?: boolean } = {}) {
  const { projectId, project } = useActiveProject();
  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId });
  const settingsQuery = trpc.recordingRouter.getSettings.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const updateSettings = trpc.recordingRouter.updateSettings.useMutation({
    onSuccess: () => void settingsQuery.refetch(),
  });
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [transcriptOpenId, setTranscriptOpenId] = useState<string | null>(null);
  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const [transcriptionError, setTranscriptionError] = useState<string | null>(null);

  const transcribeMutation = trpc.recordingRouter.transcribeRecording.useMutation({
    onSuccess: async (result, variables) => {
      setTranscribingId(null);
      if (result.status !== 'completed') {
        setTranscriptionError(result.error ?? 'Falha ao transcrever gravação.');
      } else {
        setTranscriptionError(null);
        setTranscriptOpenId(String(variables.id));
      }
      await recordingsQuery.refetch();
    },
    onError: (err) => {
      setTranscribingId(null);
      setTranscriptionError(err.message);
    },
  });

  const deleteMutation = trpc.recordingRouter.deleteRecording.useMutation({
    onSuccess: async () => {
      setPendingDelete(null);
      await recordingsQuery.refetch();
    },
  });
  const sendToChat = useSendRecordingToChat();
  const [sessions, setSessions] = useState<string[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const managerVersion = useSyncExternalStore(
    (listener) => globalRecordingSessionManager.subscribe(listener),
    () => globalRecordingSessionManager.getVersion(),
    () => 0,
  );

  const recordings = recordingsQuery.data ?? [];
  const autoTranscribe = settingsQuery.data?.autoTranscribe ?? false;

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

  const addSession = () => setSetupModalOpen(true);
  const removeSession = (id: string) => {
    globalRecordingSessionManager.removeSession(id);
    setSessions((s) => s.filter((sid) => sid !== id));
  };

  const handleSaved = (sessionKey: string) => (recordingId: string) => {
    removeSession(sessionKey);
    setPlayingId(recordingId);
    void recordingsQuery.refetch();
  };

  const openFolder = (targetPath: string) => {
    void getElectronAPI()?.openPath?.(targetPath);
  };

  const content = (
    <div className={editorialStyles.stack}>
      {recordingsQuery.isError ? (
        <div role="alert">
          <InlineStatus tone="error">
            {uiText('harness.implementation.ui.08')}{' '}
            <button type="button" onClick={() => void recordingsQuery.refetch()}>
              {uiText('harness.implementation.ui.01')}
            </button>
          </InlineStatus>
        </div>
      ) : recordingsQuery.isLoading ? (
        <div role="status">
          <InlineStatus compact>{uiText('harness.implementation.ui.09')}</InlineStatus>
        </div>
      ) : null}
      {setupModalOpen ? <RecordingSetupModal projectId={projectId} onClose={() => setSetupModalOpen(false)} /> : null}

      <EditorialScopeBar
        title={uiText('projects.recordings.scopeTitle')}
        path={settingsQuery.data?.recordingsDir ?? null}
        badges={[
          { label: `${recordings.length} gravação(ões)`, tone: 'neutral' },
          { label: autoTranscribe ? 'Transcrição automática' : 'Transcrição sob demanda', tone: autoTranscribe ? 'ok' : 'neutral' },
        ]}
        actions={
          <>
            <Toggle
              on={autoTranscribe}
              disabled={updateSettings.isPending || !projectId}
              onChange={(checked) => updateSettings.mutate({ projectId, autoTranscribe: checked })}
              label={uiText('projects.recordings.autoTranscribe')}
              ariaLabel="Transcrição automática ao encerrar gravação"
            />
            {embedded ? (
              <Button variant="primary" size="sm" onClick={addSession}>
                <Icon name="Plus" size="sm" /> {uiText('projects.new.recording.7353bb')}
              </Button>
            ) : null}
          </>
        }
      />

      {transcriptionError ? (
        <InlineStatus tone="error" compact>
          {transcriptionError}
        </InlineStatus>
      ) : null}

      {sessions.map((id) => (
        <RecordingPanel key={id} sessionId={id} projectId={projectId} onRemove={() => removeSession(id)} onSaved={handleSaved(id)} />
      ))}

      {recordings.length > 0 ? (
        <div style={harnessRecordingGridStyle}>
          {recordings.map((rec) => {
            const playbackUrl = getRecordingPlaybackUrl(projectId, rec.filename);
            const displaySources = rec.sources?.filter((source) => source.type === 'display') ?? [];
            const audioSources = rec.sources?.filter((source) => source.type === 'audio') ?? [];
            const originText = displaySources.map((source) => source.label).join(' · ') || null;
            const isTranscribing = transcribingId === rec.id && transcribeMutation.isPending;
            const isTranscriptOpen = transcriptOpenId === rec.id;
            const folderToOpen = rec.folderPath ?? directoryOf(rec.filePath);
            return (
              <div key={rec.id} style={harnessRecordingCardStyle}>
                <Inline gap={8} align="start" justify="between">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={cardTitleStyle} title={rec.name}>
                      {rec.name}
                    </div>
                    <div style={{ ...harnessScopeChipsStyle, marginTop: 6 }}>
                      <Chip tone="default">{project?.name ?? uiText('console.this.project.1bdb3a')}</Chip>
                      {rec.kind === 'meeting' ? <Chip tone="run">{uiText('ambient.meeting.badge')}</Chip> : null}
                      {rec.audioScope ? <Chip tone="default">{rec.audioScope}</Chip> : null}
                      <Chip tone={rec.hasTranscript ? 'ok' : 'default'}>{rec.hasTranscript ? 'transcript.md ✓' : 'Sem transcrição'}</Chip>
                    </div>
                    {rec.summary ? (
                      <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.4 }}>{rec.summary.slice(0, 220)}</div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ id: rec.id, name: rec.name })}
                    title={uiText('chat.delete.8e7c13')}
                    aria-label={uiText('projects.delete.recording.6753e8', { value0: rec.name })}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-err)', flexShrink: 0 }}
                  >
                    <Icon name="Trash" size="sm" />
                  </button>
                </Inline>

                {originText ? (
                  <div title={originText}>
                    <div style={originLabelStyle}>{uiText('components.source.8adfd7')}</div>
                    <div style={originStyle}>{originText}</div>
                  </div>
                ) : null}

                <div style={metaRowStyle}>
                  <span>
                    <Icon name="Clock" size="sm" /> {formatDuration(rec.durationMs)}
                  </span>
                  <span>
                    <Icon name="HardDrive" size="sm" /> {formatSize(rec.fileSize)}
                  </span>
                  <span>{new Date(rec.createdAt).toLocaleString(UI_LOCALE)}</span>
                </div>

                {audioSources.length > 0 && (
                  <div style={sourcesRowStyle}>
                    {audioSources.map((source, idx) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: read-only static list; labels may repeat across inputs
                      <span key={`${source.type}-${source.label}-${idx}`} style={sourceChipStyle} title={source.label}>
                        🎤 {source.label}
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

                {isTranscriptOpen && <RecordingTranscriptDrawer recordingId={rec.id} projectId={projectId} onSaved={() => void recordingsQuery.refetch()} />}

                <div style={harnessRecordingActionsStyle}>
                  <Button variant={playingId === rec.id ? 'ghost' : 'default'} size="sm" onClick={() => setPlayingId(playingId === rec.id ? null : rec.id)}>
                    <Icon name={playingId === rec.id ? 'Stop' : 'PlayO'} size="sm" />{' '}
                    {playingId === rec.id ? uiText('components.close.7b2006') : uiText('components.watch.3c8d6f')}
                  </Button>
                  <div style={harnessRecordingSecondaryActionsStyle}>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isTranscribing}
                      onClick={() => {
                        setTranscriptionError(null);
                        setTranscribingId(rec.id);
                        transcribeMutation.mutate({ id: rec.id, projectId });
                      }}
                      title={uiText('projects.recordings.transcribeHint')}
                    >
                      {isTranscribing ? <Icon name="Loader" style={{ width: 13, height: 13 }} /> : <Icon name="Sparkles" style={{ width: 13, height: 13 }} />}{' '}
                      {rec.hasTranscript ? 'Retranscrever' : 'Transcrever'}
                    </Button>
                    <Button
                      variant={isTranscriptOpen ? 'primary' : 'ghost'}
                      size="sm"
                      onClick={() => setTranscriptOpenId(isTranscriptOpen ? null : rec.id)}
                      title={uiText('projects.recordings.openTranscriptTitle')}
                    >
                      <Icon name="FileText" style={{ width: 13, height: 13 }} /> {uiText('projects.recordings.transcript')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void sendToChat(rec)} title={uiText('projects.send.to.chat.6313a8')}>
                      <Icon name="Chat" size="sm" /> Chat
                    </Button>
                    {rec.kind === 'meeting' && rec.bundleDir ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const prompt = [
                            `Analise a reunião gravada "${rec.name}" do projeto ${project?.name ?? projectId}.`,
                            `Arquivos locais:`,
                            `- Transcrição: ${rec.bundleDir}/transcript.md`,
                            `- Notas: ${rec.bundleDir}/notes.md`,
                            `- Áudio: ${rec.filePath}`,
                          ].join('\n');
                          void navigator.clipboard?.writeText(prompt).catch(() => undefined);
                        }}
                      >
                        <Icon name="Copy" size="sm" /> {uiText('ambient.meeting.copyPrompt')}
                      </Button>
                    ) : null}
                    <LinkButton variant="ghost" size="sm" href={playbackUrl} download={`${rec.name}.webm`} title={uiText('projects.download.video.802919')}>
                      <Icon name="Download" size="sm" /> {uiText('components.download.aaf7c7')}
                    </LinkButton>
                    {isElectron() && (
                      <Button variant="ghost" size="sm" onClick={() => openFolder(folderToOpen)} title={uiText('projects.open.folder.in.finder.2918ee')}>
                        <Icon name="FolderOpen" size="sm" /> {uiText('components.folder.ea6752')}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : !recordingsQuery.isLoading && !recordingsQuery.isError && sessions.length === 0 ? (
        <EmptyState
          icon="PlayO"
          title={uiText('projects.no.recordings.45168b')}
          description={uiText('projects.start.a.new.session.to.capture.your.screen.and.91ce44')}
          actions={[{ label: uiText('projects.new.recording.7353bb'), variant: 'primary', onClick: addSession }]}
          density="panel"
        />
      ) : null}
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={uiText('projects.delete.recording.d2f480')}
        message={pendingDelete ? uiText('projects.delete.the.media.file.and.its.metadata.will.238737', { value0: pendingDelete.name }) : ''}
        confirmLabel={uiText('projects.delete.recording.d2f480')}
        cancelLabel={uiText('components.cancel.c111e0')}
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteMutation.error?.message ?? null}
        onConfirm={() => pendingDelete && deleteMutation.mutate({ id: pendingDelete.id, projectId })}
        onCancel={() => {
          if (!deleteMutation.isPending) setPendingDelete(null);
        }}
      />
    </div>
  );

  if (embedded) return content;

  return (
    <HarnessSection
      id="harness-recordings"
      icon="PlayO"
      title={uiText('components.recordings.af7ab8')}
      description={uiText('projects.videos.saved.in.this.project.recordings.from.other.bac771', { value0: project?.name ? ` (${project.name})` : '' })}
      actions={
        <Button variant="default" size="sm" onClick={addSession}>
          <Icon name="Plus" size="sm" /> {uiText('projects.new.recording.7353bb')}
        </Button>
      }
    >
      {content}
    </HarnessSection>
  );
}
