import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { config } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  consoleMetricPillStyle,
  consoleMetricRowStyle,
  consolePanelContentStyle,
  consolePanelStyle,
  consoleSectionBodyStyle,
  consoleSectionCardStyle,
  consoleSectionDescStyle,
  consoleSectionHeaderStyle,
  consoleSectionTitleStyle,
} from '../../consoleViewLayout';
import { KnowledgeDerivedActions } from './KnowledgeDerivedActions';
import { KnowledgeGraphPanel } from './KnowledgeGraphPanel';
import styles from './KnowledgeLayout.module.css';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

interface KnowledgeLabDetailProps {
  labId: string;
  projectId: string;
  onDelete: () => void;
  onUpdated: () => void;
}

const tabBarStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 0,
  borderBottom: '1px solid var(--lk-border)',
  padding: '0 16px',
  background: 'var(--lk-bg)',
};

const tabStyle = (active: boolean): CSSProperties => ({
  padding: '10px 16px',
  fontSize: 12,
  fontWeight: 600,
  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
  background: 'transparent',
  border: 'none',
  borderBottom: active ? '2px solid var(--lk-accent)' : '2px solid transparent',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
});

const headerStyle: CSSProperties = {
  padding: '16px 20px',
  display: 'flex',
  flexWrap: 'wrap',
  gap: 12,
  overflowWrap: 'anywhere',
  alignItems: 'center',
  justifyContent: 'space-between',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const headerTitleStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};

const deleteBtnStyle: CSSProperties = {
  border: '1px solid var(--lk-border-danger, var(--lk-border))',
  borderRadius: 6,
  background: 'transparent',
  padding: '5px 12px',
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-danger, #e55)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
};

const itemRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '10px 0',
  borderBottom: '1px solid var(--lk-border)',
  gap: 12,
};

const itemNameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--lk-fg)',
};

const itemMetaStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const badgeStyle = (status: string): CSSProperties => ({
  padding: '2px 8px',
  borderRadius: 4,
  fontSize: 10.5,
  fontWeight: 600,
  textTransform: 'uppercase',
  background: status === 'indexed' ? 'var(--lk-bg-success, #e8f5e9)' : status === 'failed' ? 'var(--lk-bg-danger, #fbe9e7)' : 'var(--lk-bg-2)',
  color: status === 'indexed' ? 'var(--lk-fg-success, #2e7d32)' : status === 'failed' ? 'var(--lk-fg-danger, #c62828)' : 'var(--lk-fg-3)',
});

type Tab = 'sources' | 'notes' | 'artifacts' | 'search' | 'graph';

function InlineJob({ status, stage, progress, error }: { status: string; stage: string; progress: number; error: string | null }) {
  return (
    <Text as="div" size={11} style={{ color: status === 'failed' ? 'var(--lk-fg-danger)' : 'var(--lk-fg-3)' }} title={error ?? undefined}>
      {stage}: {status} · {Math.round(progress * 100)}%{error ? ` · ${error}` : ''}
    </Text>
  );
}

export function KnowledgeLabDetail({ labId, projectId, onDelete, onUpdated }: KnowledgeLabDetailProps) {
  const [tab, setTab] = useState<Tab>('sources');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceType, setSourceType] = useState<'text' | 'code' | 'file' | 'url' | 'repository'>('text');
  const [sourceValue, setSourceValue] = useState('');
  const { user: uploadUser } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [uploadAttempt, setUploadAttempt] = useState<{ file: File; id: string } | null>(null);
  const uploadRequest = useRef<AbortController | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset upload state when the lab, project, or signed-in user changes
  useEffect(() => {
    setUploadAttempt(null);
    setUploadError(null);
    setUploading(false);
    return () => uploadRequest.current?.abort();
  }, [labId, projectId, uploadUser ? ('sub' in uploadUser ? uploadUser.sub : uploadUser.email) : null]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'archived'>('active');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [removingSourceId, setRemovingSourceId] = useState<string | null>(null);
  const [pendingSyncAll, setPendingSyncAll] = useState(false);
  const [pendingRemoveSource, setPendingRemoveSource] = useState<{ id: string; name: string } | null>(null);

  // biome-ignore lint/suspicious/noExplicitAny: tRPC UUID type coercion
  const labQuery = trpc.knowledgeLabsRouter.queryLabById.useQuery({ id: labId as any, projectId: projectId as any });
  const deleteMutation = trpc.knowledgeLabsRouter.deleteLab.useMutation({ onSuccess: onDelete });
  const updateMutation = trpc.knowledgeLabsRouter.updateLab.useMutation({
    onSuccess: async () => {
      setEditing(false);
      await labQuery.refetch();
      onUpdated();
    },
  });
  // biome-ignore lint/suspicious/noExplicitAny: tRPC UUID type coercion
  const notesQuery = trpc.knowledgeLabsRouter.queryNotes.useQuery({ labId: labId as any, projectId: projectId as any });
  const jobsQuery = trpc.knowledgeLabsRouter.queryIngestionJobs.useQuery({ labId: labId as never, projectId: projectId as never, limit: 20 });
  const searchMutation = trpc.knowledgeLabsRouter.retrieveKnowledge.useQuery(
    // biome-ignore lint/suspicious/noExplicitAny: tRPC UUID type coercion
    { projectId: labQuery.data?.projectId as any, labId: labId as any, query: searchQuery },
    { enabled: tab === 'search' && searchQuery.length > 1 },
  );
  const processMutation = trpc.knowledgeLabsRouter.processSource.useMutation({
    onSettled: () => Promise.all([labQuery.refetch(), jobsQuery.refetch()]),
  });
  const removeSourceMutation = trpc.knowledgeLabsRouter.removeSource.useMutation({
    onSuccess: async () => {
      setRemovingSourceId(null);
      await Promise.all([labQuery.refetch(), jobsQuery.refetch()]);
    },
    onSettled: () => setRemovingSourceId(null),
  });
  const addSourceMutation = trpc.knowledgeLabsRouter.addSource.useMutation({
    onSuccess: () => {
      setSourceName('');
      setSourceValue('');
      void labQuery.refetch();
    },
  });
  const updateNoteMutation = trpc.knowledgeLabsRouter.updateNote.useMutation({ onSuccess: () => void notesQuery.refetch() });
  const deleteNoteMutation = trpc.knowledgeLabsRouter.deleteNote.useMutation({ onSuccess: () => notesQuery.refetch() });
  const deleteArtifactMutation = trpc.knowledgeLabsRouter.deleteArtifact.useMutation({ onSuccess: () => labQuery.refetch() });
  const incorporateMutation = trpc.knowledgeLabsRouter.incorporateDerived.useMutation({
    onSuccess: () => void labQuery.refetch(),
  });
  const updateArtifactMutation = trpc.knowledgeLabsRouter.updateArtifact.useMutation({ onSuccess: () => void labQuery.refetch() });
  const pendingIngestionQuery = trpc.knowledgeLabsRouter.queryPendingIngestion.useQuery(
    { projectId: projectId as never },
    { enabled: Boolean(labQuery.data?.isDefault) },
  );
  const ingestHistoryMutation = trpc.knowledgeLabsRouter.ingestProjectHistory.useMutation({
    onSuccess: () => Promise.all([labQuery.refetch(), jobsQuery.refetch(), pendingIngestionQuery.refetch()]),
  });
  const autoIngestMutation = trpc.knowledgeLabsRouter.updateLab.useMutation({ onSuccess: () => void labQuery.refetch() });
  const uploadFile = async (attempt: { file: File; id: string }) => {
    const { file } = attempt;
    uploadRequest.current?.abort();
    const request = new AbortController();
    uploadRequest.current = request;
    setUploadAttempt(attempt);
    setUploading(true);
    setUploadError(null);
    try {
      const path = `/api/knowledge/projects/${projectId}/labs/${labId}/upload?filename=${encodeURIComponent(file.name)}`;
      const url = config.trpcUrl.startsWith('http')
        ? `${new URL(config.trpcUrl).origin}${path}`
        : window.location.port === '5173'
          ? `http://localhost:3000${path}`
          : path;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'x-lilka-upload-id': attempt.id },
        body: file,
        signal: request.signal,
      });
      if (!response.ok)
        throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? `Upload failed (${response.status})`);
      if (request.signal.aborted) return;
      setUploadAttempt(null);
      await labQuery.refetch();
    } catch (error) {
      if (request.signal.aborted) return;
      setUploadError(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      if (!request.signal.aborted) setUploading(false);
    }
  };

  const lab = labQuery.data;

  if (!lab) {
    return <Text as="div" size={13} tone="muted" style={{ padding: 20 }}>{labQuery.isLoading ? 'Loading...' : 'Lab not found'}</Text>;
  }

  const syncableSources = lab.sources.filter((source) => source.status !== 'disabled' && source.status !== 'extracting' && source.status !== 'indexing');
  const remoteSyncCount = syncableSources.filter(
    (source) => source.sourceType === 'url' || source.sourceType === 'repository' || source.sourceType === 'connector',
  ).length;
  const runSyncAll = async () => {
    setPendingSyncAll(false);
    for (const source of syncableSources) {
      try {
        await processMutation.mutateAsync({ id: source.id as unknown as string, projectId: projectId as never });
      } catch {
        // The mutation exposes the error and leaves remaining sources available
        // for an explicit retry instead of generating an unhandled rejection.
        return;
      }
    }
    await Promise.all([labQuery.refetch(), jobsQuery.refetch()]);
  };

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header */}
      <div style={headerStyle}>
        {editing ? (
          <div style={{ display: 'grid', gap: 8, flex: 1 }}>
            <input aria-label={uiText('console.knowledge.lab.name.5bdf1b')} value={editName} onChange={(event) => setEditName(event.target.value)} />
            <textarea
              aria-label={uiText('console.knowledge.lab.description.0debef')}
              value={editDescription}
              onChange={(event) => setEditDescription(event.target.value)}
            />
            <input
              aria-label={uiText('components.knowledge.lab.tags.200ae4')}
              value={editTags}
              onChange={(event) => setEditTags(event.target.value)}
              placeholder={uiText('console.comma.separated.tags.1484ed')}
            />
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('components.knowledge.lab.status.630ab5')}
              value={editStatus}
              onChange={(event) => setEditStatus(event.target.value as 'active' | 'archived')}
            >
              <option value="active">{uiText('components.active.8263fd')}</option>
              <option value="archived">{uiText('components.archived.8d036b')}</option>
            </select>
            {updateMutation.error ? (
              <Text role="alert" as="div" size={12} style={{ color: 'var(--lk-fg-danger)' }}>
                {updateMutation.error.message}
              </Text>
            ) : null}
            <Inline gap={8} align="stretch">
              <button
                type="button"
                disabled={updateMutation.isPending || !editName.trim()}
                onClick={() =>
                  updateMutation.mutate({
                    id: labId as never,
                    projectId: projectId as never,
                    name: editName,
                    description: editDescription || null,
                    tags: editTags
                      .split(',')
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                    status: editStatus,
                  })
                }
              >
                {updateMutation.isPending ? uiText('components.saving.87ef46') : uiText('chat.save.93bf2d')}
              </button>
              <button
                type="button"
                disabled={updateMutation.isPending}
                onClick={() => {
                  updateMutation.reset();
                  setEditing(false);
                }}
              >
                {uiText('components.cancel.c111e0')}
              </button>
            </Inline>
          </div>
        ) : (
          <>
            <div>
              <div style={headerTitleStyle}>{lab.name}</div>
              {lab.description && <Text as="div" size={12} tone="muted" style={{ marginTop: 2 }}>{lab.description}</Text>}
            </div>
            <Inline gap={8} align="stretch">
              <button
                type="button"
                onClick={() => {
                  updateMutation.reset();
                  setEditName(lab.name);
                  setEditDescription(lab.description ?? '');
                  setEditTags(lab.tags.join(', '));
                  setEditStatus(lab.status);
                  setEditing(true);
                }}
              >
                {uiText('chat.edit.2b5f23')}
              </button>
              <button
                type="button"
                style={deleteBtnStyle}
                onClick={() => {
                  deleteMutation.reset();
                  setDeleteConfirmation('');
                  setConfirmingDelete(true);
                }}
              >
                {uiText('console.delete.lab.610dad')}
              </button>
            </Inline>
          </>
        )}
      </div>

      {confirmingDelete ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={uiText('console.confirm.knowledge.lab.deletion.f34c63')}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !deleteMutation.isPending) setConfirmingDelete(false);
          }}
          style={{ padding: 16, borderBottom: '1px solid var(--lk-border)', background: 'var(--lk-bg-danger, var(--lk-bg-2))' }}
        >
          <strong>
            {uiText('console.delete.4d81d6')}
            {lab.name}”?
          </strong>
          <Text as="p" size={12}>{uiText('console.sources.notes.artifacts.the.search.index.and.bindings.will.e5260a')}</Text>
          <input
            aria-label={uiText('console.name.to.confirm.deletion.48ea32')}
            value={deleteConfirmation}
            onChange={(event) => setDeleteConfirmation(event.target.value)}
          />
          {deleteMutation.error ? (
            <Text role="alert" as="div" size={12} style={{ color: 'var(--lk-fg-danger)' }}>
              {deleteMutation.error.message}
            </Text>
          ) : null}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" disabled={deleteMutation.isPending} onClick={() => setConfirmingDelete(false)}>
              {uiText('components.cancel.c111e0')}
            </button>
            <button
              type="button"
              style={deleteBtnStyle}
              disabled={deleteMutation.isPending || deleteConfirmation !== lab.name}
              onClick={() => deleteMutation.mutate({ id: labId as never, projectId: projectId as never })}
            >
              {deleteMutation.isPending ? uiText('components.deleting.9e3daa') : uiText('console.delete.permanently.e6e6cb')}
            </button>
          </div>
        </div>
      ) : null}

      {/* Metrics */}
      <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--lk-border)' }}>
        <div style={consoleMetricRowStyle}>
          <span style={consoleMetricPillStyle}>{lab.sourceCount} sources</span>
          <span style={consoleMetricPillStyle}>{lab.artifactCount} artifacts</span>
          <span style={consoleMetricPillStyle}>{lab.tags.length} tags</span>
          <span style={consoleMetricPillStyle}>{lab.status}</span>
        </div>
      </div>

      {lab.isDefault ? (
        <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)' }}>
          <Inline wrap align="center" justify="between" gap={12}>
            <div style={{ minWidth: 0 }}>
              <Text as="div" size={13} weight={700} tone="default">{uiText('console.project.memory.ingestion.aa11bb')}</Text>
              <Text as="div" tone="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                {uiText('console.pending.conversations.chronicles.memories.cc22dd', {
                  value0: pendingIngestionQuery.data?.conversation ?? 0,
                  value1: pendingIngestionQuery.data?.chronicle ?? 0,
                  value2: pendingIngestionQuery.data?.memory ?? 0,
                })}
              </Text>
            </div>
            <Inline align="center" gap={12}>
              <Text as="label" size={12} tone="secondary" style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}>
                <input
                  type="checkbox"
                  checked={lab.autoIngestConversations}
                  disabled={autoIngestMutation.isPending}
                  onChange={(event) =>
                    autoIngestMutation.mutate({ id: labId as never, projectId: projectId as never, autoIngestConversations: event.target.checked })
                  }
                />
                {uiText('console.auto.ingest.conversations.after.chat.dd33ee')}
              </Text>
              <button
                type="button"
                style={{ ...deleteBtnStyle, color: 'var(--lk-accent)', borderColor: 'var(--lk-accent)' }}
                disabled={ingestHistoryMutation.isPending}
                onClick={() => ingestHistoryMutation.mutate({ projectId: projectId as never })}
              >
                {ingestHistoryMutation.isPending ? uiText('components.processing.53acce') : uiText('console.ingest.pending.now.ee44ff')}
              </button>
            </Inline>
          </Inline>
          {ingestHistoryMutation.data ? (
            <Text as="div" size={11} tone="muted" style={{ marginTop: 6 }}>
              {uiText('console.ingestion.result.created.updated.skipped.ff5500', {
                value0: ingestHistoryMutation.data.created,
                value1: ingestHistoryMutation.data.updated,
                value2: ingestHistoryMutation.data.skipped,
              })}
            </Text>
          ) : null}
          {ingestHistoryMutation.error ? (
            <Text role="alert" as="div" size={11} style={{ color: 'var(--lk-fg-danger)', marginTop: 6 }}>
              {ingestHistoryMutation.error.message}
            </Text>
          ) : null}
        </div>
      ) : null}

      {/* Tab bar */}
      <div style={tabBarStyle}>
        <button type="button" style={tabStyle(tab === 'sources')} onClick={() => setTab('sources')}>
          Sources
        </button>
        <button type="button" style={tabStyle(tab === 'notes')} onClick={() => setTab('notes')}>
          Notes
        </button>
        <button type="button" style={tabStyle(tab === 'artifacts')} onClick={() => setTab('artifacts')}>
          Artifacts
        </button>
        <button type="button" style={tabStyle(tab === 'search')} onClick={() => setTab('search')}>
          Search
        </button>
        <button type="button" style={tabStyle(tab === 'graph')} onClick={() => setTab('graph')}>
          Graph
        </button>
      </div>

      {/* Tab content */}
      <div style={consolePanelStyle}>
        <div style={consolePanelContentStyle}>
          {tab === 'sources' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>{uiText('components.sources.8c17f1')}</h3>
                <p style={consoleSectionDescStyle}>{uiText('console.synchronization.is.always.manual.sources.never.access.the.network.600ba4')}</p>
                <button
                  type="button"
                  style={deleteBtnStyle}
                  disabled={!syncableSources.length || processMutation.isPending}
                  onClick={() => setPendingSyncAll(true)}
                >
                  {uiText('components.sync.all.b3922f')}
                </button>
              </div>
              <div style={consoleSectionBodyStyle}>
                <Text as="label" size={12} style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  marginBottom: 12,
                }}>
                  <span>{uiText('components.managed.upload.63a9be')}</span>
                  <input
                    type="file"
                    accept=".txt,.md,.markdown,.json,.yaml,.yml,.xml,.html,.htm,.css,.scss,.js,.jsx,.ts,.tsx,.py,.java,.go,.rs,.sql,.sh,.csv,.tsv,.xls,.xlsx,.xlsm,.docx,.pptx,.pdf,.png,.jpg,.jpeg,.gif,.webp,.tif,.tiff"
                    aria-describedby="knowledge-upload-formats"
                    disabled={uploading}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadFile({ file, id: crypto.randomUUID() });
                      event.currentTarget.value = '';
                    }}
                  />
                  {uploading ? <span role="status">{uiText('components.uploading.5e91dc')}</span> : null}
                  {uploadError ? (
                    <span role="alert" style={{ color: 'var(--lk-fg-danger)' }}>
                      {uploadError}
                    </span>
                  ) : null}
                </Text>
                {uploadAttempt && !uploading ? (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                    <span>{uploadAttempt.file.name}</span>
                    <button type="button" onClick={() => void uploadFile(uploadAttempt)}>
                      {uiText('knowledge.upload.retry')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadAttempt(null);
                        setUploadError(null);
                      }}
                    >
                      {uiText('knowledge.upload.discard')}
                    </button>
                  </div>
                ) : null}
                <p id="knowledge-upload-formats" style={consoleSectionDescStyle}>
                  {uiText('console.text.code.html.pdf.docx.pptx.csv.tsv.xls.29ae5c')}
                </p>
                {(jobsQuery.data?.items ?? []).some((job) => job.status === 'running' || job.status === 'pending' || job.status === 'failed') ? (
                  <div style={{ marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {(jobsQuery.data?.items ?? [])
                      .filter((job) => job.status === 'running' || job.status === 'pending' || job.status === 'failed')
                      .slice(0, 5)
                      .map((job) => (
                        <InlineJob key={job.id} status={job.status} stage={job.stage} progress={job.progress} error={job.errorMessage} />
                      ))}
                  </div>
                ) : null}
                <div className={styles.sourceFields}>
                  <select
                    className="lk-select lk-control-compact"
                    aria-label={uiText('console.source.type.d448f7')}
                    value={sourceType}
                    onChange={(event) => setSourceType(event.target.value as typeof sourceType)}
                    style={{ padding: 8, border: '1px solid var(--lk-border)', borderRadius: 6, background: 'var(--lk-bg)', color: 'var(--lk-fg)' }}
                  >
                    <option value="text">{uiText('components.text.6eeba6')}</option>
                    <option value="code">{uiText('components.code.c35510')}</option>
                    <option value="file">{uiText('console.project.file.d0fa51')}</option>
                    <option value="repository">{uiText('console.project.repository.4632b2')}</option>
                    <option value="url">{uiText('console.public.url.3abdb5')}</option>
                  </select>
                  <input
                    aria-label={uiText('console.source.name.ee13a1')}
                    value={sourceName}
                    onChange={(event) => setSourceName(event.target.value)}
                    placeholder={uiText('console.source.name.ee13a1')}
                    style={{ padding: 8, border: '1px solid var(--lk-border)', borderRadius: 6, background: 'var(--lk-bg)', color: 'var(--lk-fg)' }}
                  />
                  <textarea
                    aria-label={
                      sourceType === 'text' || sourceType === 'code'
                        ? uiText('console.source.content.593260')
                        : sourceType === 'url'
                          ? uiText('console.public.source.url.c79ae5')
                          : uiText('console.source.path.in.the.project.624741')
                    }
                    value={sourceValue}
                    onChange={(event) => setSourceValue(event.target.value)}
                    placeholder={
                      sourceType === 'text' || sourceType === 'code'
                        ? uiText('console.source.content.593260')
                        : sourceType === 'url'
                          ? 'https://...'
                          : uiText('console.relative.path.within.the.project.a1fa6a')
                    }
                    style={{
                      gridColumn: '1 / -1',
                      minHeight: 76,
                      padding: 8,
                      border: '1px solid var(--lk-border)',
                      borderRadius: 6,
                      background: 'var(--lk-bg)',
                      color: 'var(--lk-fg)',
                      resize: 'vertical',
                    }}
                  />
                  <button
                    type="button"
                    disabled={!sourceName.trim() || !sourceValue.trim() || addSourceMutation.isPending}
                    onClick={() =>
                      addSourceMutation.mutate({
                        labId: lab.id,
                        projectId: projectId as never,
                        sourceType,
                        name: sourceName.trim(),
                        ...(sourceType === 'text' || sourceType === 'code' ? { content: sourceValue } : { uri: sourceValue.trim() }),
                      } as never)
                    }
                    style={{ ...deleteBtnStyle, gridColumn: '2', justifySelf: 'end', color: 'var(--lk-accent)', borderColor: 'var(--lk-accent)' }}
                  >
                    {uiText('console.add.source.b52622')}
                  </button>
                  {addSourceMutation.error ? (
                    <Text as="div" size={11} style={{ gridColumn: '1 / -1', color: 'var(--lk-fg-danger)' }}>{addSourceMutation.error.message}</Text>
                  ) : null}
                </div>
                {lab.sources.length === 0 ? (
                  <Text as="div" size={12} tone="muted">{uiText('console.no.sources.yet.use.the.upload.or.the.form.d40581')}</Text>
                ) : (
                  lab.sources.map((source) => (
                    <div key={source.id} style={itemRowStyle}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={itemNameStyle}>{source.name}</div>
                        <div style={itemMetaStyle}>
                          {source.sourceType} · {source.chunkCount} chunks
                          {source.uri && ` · ${source.uri}`}
                        </div>
                      </div>
                      <Inline gap={8} align="center">
                        <span style={badgeStyle(source.status)}>{source.status}</span>
                        {(source.status === 'pending' || source.status === 'stale' || source.status === 'failed' || source.status === 'ready') && (
                          <button
                            type="button"
                            disabled={processMutation.isPending}
                            style={{
                              ...deleteBtnStyle,
                              color: 'var(--lk-accent)',
                              borderColor: 'var(--lk-accent)',
                            }}
                            onClick={() => processMutation.mutate({ id: source.id as unknown as string, projectId: projectId as never })}
                          >
                            {processMutation.isPending && processMutation.variables?.id === source.id
                              ? uiText('components.processing.53acce')
                              : source.status === 'failed'
                                ? uiText('components.try.again.04fc24')
                                : source.status === 'ready'
                                  ? uiText('components.reprocess.260b39')
                                  : uiText('components.sync.e32f49')}
                          </button>
                        )}
                        {source.status !== 'disabled' ? (
                          <button
                            type="button"
                            style={deleteBtnStyle}
                            disabled={removeSourceMutation.isPending}
                            onClick={() => {
                              setPendingRemoveSource({ id: source.id, name: source.name });
                            }}
                          >
                            {removingSourceId === source.id ? uiText('components.removing.b9a8d1') : uiText('chat.remove.4bd4ea')}
                          </button>
                        ) : null}
                        {source.errorMessage ? (
                          <details style={{ color: 'var(--lk-fg-danger)', fontSize: 11, maxWidth: 280, overflowWrap: 'anywhere' }}>
                            <summary>{uiText('console.view.error.3b5c1f')}</summary>
                            {source.errorMessage}
                          </details>
                        ) : null}
                      </Inline>
                    </div>
                  ))
                )}
                {processMutation.error ? (
                  <Text role="alert" as="div" size={11} style={{ color: 'var(--lk-fg-danger)' }}>
                    {uiText('console.could.not.process.the.source.6d490b')} {processMutation.error.message}
                    {uiText('console.try.again.from.the.source.action.40f60c')}
                  </Text>
                ) : null}
                {removeSourceMutation.error ? (
                  <Text role="alert" as="div" size={11} style={{ color: 'var(--lk-fg-danger)' }}>
                    {removeSourceMutation.error.message}
                  </Text>
                ) : null}
              </div>
            </div>
          )}

          {tab === 'notes' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>Notes</h3>
                <p style={consoleSectionDescStyle}>Knowledge proposed by agents or created manually.</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                {(notesQuery.data ?? []).length === 0 ? (
                  <Text as="div" size={12} tone="muted">No notes yet. Agents can propose notes using the propose_knowledge_note tool.</Text>
                ) : (
                  (notesQuery.data ?? []).map((note) => (
                    <div key={note.id} style={itemRowStyle}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={itemNameStyle}>{note.title}</div>
                        <div style={itemMetaStyle}>
                          {note.proposedBy ?? 'user'} · {note.tags.join(', ') || 'no tags'}
                        </div>
                      </div>
                      <span style={badgeStyle(note.status === 'accepted' ? 'indexed' : note.status === 'rejected' ? 'failed' : 'pending')}>{note.status}</span>
                      <KnowledgeDerivedActions
                        key={note.id}
                        kind="nota"
                        title={note.title}
                        content={note.content}
                        onUpdate={(changes) => updateNoteMutation.mutateAsync({ id: note.id, projectId: projectId as never, ...changes })}
                        onDelete={() => deleteNoteMutation.mutateAsync({ id: note.id, projectId: projectId as never })}
                      />
                      {note.status === 'proposed' ? (
                        <>
                          <button
                            type="button"
                            style={deleteBtnStyle}
                            onClick={() => updateNoteMutation.mutate({ id: note.id, projectId: projectId as never, status: 'accepted' })}
                          >
                            {uiText('components.accept.bb569b')}
                          </button>
                          <button
                            type="button"
                            style={deleteBtnStyle}
                            onClick={() => updateNoteMutation.mutate({ id: note.id, projectId: projectId as never, status: 'rejected' })}
                          >
                            {uiText('components.reject.eedfd1')}
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        style={deleteBtnStyle}
                        onClick={() => incorporateMutation.mutate({ id: note.id, projectId: projectId as never, kind: 'note' })}
                      >
                        {uiText('components.incorporate.224cc6')}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'artifacts' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>Artifacts</h3>
                <p style={consoleSectionDescStyle}>Generated documents, reports, summaries, and deliverables.</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                {lab.artifacts.length === 0 ? (
                  <Text as="div" size={12} tone="muted">
                    No artifacts yet. Agents can generate artifacts using the generate_knowledge_artifact tool.
                  </Text>
                ) : (
                  lab.artifacts.map((artifact) => (
                    <div key={artifact.id} style={itemRowStyle}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={itemNameStyle}>{artifact.title}</div>
                        <div style={itemMetaStyle}>
                          {artifact.artifactType} · {artifact.citations.length} citations · {artifact.createdBy ?? 'unknown'}
                        </div>
                      </div>
                      <span style={badgeStyle(artifact.status === 'published' ? 'indexed' : 'pending')}>{artifact.status}</span>
                      <KnowledgeDerivedActions
                        key={artifact.id}
                        kind="artefato"
                        title={artifact.title}
                        content={artifact.content}
                        onUpdate={(changes) => updateArtifactMutation.mutateAsync({ id: artifact.id, projectId: projectId as never, ...changes })}
                        onDelete={() => deleteArtifactMutation.mutateAsync({ id: artifact.id, projectId: projectId as never })}
                      />
                      {artifact.status === 'draft' ? (
                        <button
                          type="button"
                          style={deleteBtnStyle}
                          onClick={() => updateArtifactMutation.mutate({ id: artifact.id, projectId: projectId as never, status: 'published' })}
                        >
                          {uiText('components.publish.9df643')}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        style={deleteBtnStyle}
                        onClick={() => incorporateMutation.mutate({ id: artifact.id, projectId: projectId as never, kind: 'artifact' })}
                      >
                        {uiText('components.incorporate.224cc6')}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'search' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>Search Knowledge</h3>
                <p style={consoleSectionDescStyle}>Search across indexed content in this lab.</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                <input
                  type="text"
                  aria-label={uiText('knowledge.lab.search.label')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search knowledge..."
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    border: '1px solid var(--lk-border)',
                    borderRadius: 8,
                    background: 'var(--lk-bg)',
                    color: 'var(--lk-fg)',
                    fontSize: 13,
                    fontFamily: 'var(--lk-ff)',
                  }}
                />
                {searchMutation.data && searchMutation.data.citations.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    {searchMutation.data.citations.map((chunk) => (
                      <div
                        key={chunk.chunkId}
                        style={{
                          padding: '12px 14px',
                          border: '1px solid var(--lk-border)',
                          borderRadius: 8,
                          background: 'var(--lk-bg)',
                          fontSize: 12.5,
                          lineHeight: 1.5,
                        }}
                      >
                        <Text as="div" size={11} weight={700} tone="secondary" style={{ marginBottom: 4 }}>{chunk.sourceTitle}</Text>
                        <Text as="div" tone="default" style={{ whiteSpace: 'pre-wrap' }}>{chunk.content.slice(0, 400)}</Text>
                        <Text as="div" tone="muted" style={{ marginTop: 6, fontSize: 10.5 }}>
                          {searchMutation.data.degradedMode} · score {chunk.score.toFixed(4)} · {chunk.sourceId}:{chunk.sourceVersionId ?? 'legacy'}:
                          {chunk.chunkId}
                        </Text>
                      </div>
                    ))}
                  </div>
                )}
                {searchMutation.data?.citations.length === 0 && searchQuery.length > 1 && (
                  <Text as="div" size={12} tone="muted" style={{ padding: 8 }}>No results found.</Text>
                )}
              </div>
            </div>
          )}

          {tab === 'graph' && (
            <div style={consoleSectionCardStyle}>
              <div style={consoleSectionHeaderStyle}>
                <h3 style={consoleSectionTitleStyle}>{uiText('console.entity.relationship.graph.gg3344')}</h3>
                <p style={consoleSectionDescStyle}>{uiText('console.entities.linked.by.co.occurrence.across.indexed.chunks.gg5566')}</p>
              </div>
              <div style={consoleSectionBodyStyle}>
                <KnowledgeGraphPanel labId={labId} projectId={projectId} />
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={pendingSyncAll}
        title={uiText('components.sync.all.b3922f')}
        message={uiText('console.sync.source.s.now.cbad55', {
          value0: syncableSources.length,
          value1: remoteSyncCount > 0 ? uiText('console.source.s.may.access.the.network.or.repository.2d6828', { value0: remoteSyncCount }) : '',
        })}
        variant="primary"
        isPending={processMutation.isPending}
        errorMessage={processMutation.error?.message ?? null}
        onCancel={() => {
          if (!processMutation.isPending) setPendingSyncAll(false);
        }}
        onConfirm={() => void runSyncAll()}
      />

      <ConfirmDialog
        isOpen={pendingRemoveSource !== null}
        title={uiText('chat.remove.4bd4ea')}
        message={pendingRemoveSource ? uiText('console.remove.source.it.will.be.disabled.and.excluded.33c597', { value0: pendingRemoveSource.name }) : ''}
        confirmLabel={uiText('chat.remove.4bd4ea')}
        isPending={removeSourceMutation.isPending}
        errorMessage={removeSourceMutation.error?.message ?? null}
        onCancel={() => {
          if (!removeSourceMutation.isPending) setPendingRemoveSource(null);
        }}
        onConfirm={() => {
          if (!pendingRemoveSource) return;
          setRemovingSourceId(pendingRemoveSource.id);
          removeSourceMutation.mutate(
            { id: pendingRemoveSource.id as never, projectId: projectId as never },
            { onSettled: () => setPendingRemoveSource(null) },
          );
        }}
      />
    </div>
  );
}
