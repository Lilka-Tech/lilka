import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { LocalModelDownloadDialog } from '@/client/lilka/features/console/views/SettingsView/tabs/LocalModelDownloadDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './ProjectIndexSettingsPanel.module.css';

type OriginKey = 'dotagents' | 'conversation' | 'task' | 'memory' | 'chronicle';
type OriginCounts = { indexed: number; pending: number; total: number };

const ORIGIN_ITEMS: readonly { key: OriginKey; labelKey: string }[] = [
  { key: 'dotagents', labelKey: 'projectIndex.origin.dotagents' },
  { key: 'conversation', labelKey: 'projectIndex.origin.conversation' },
  { key: 'task', labelKey: 'projectIndex.origin.task' },
  { key: 'memory', labelKey: 'projectIndex.origin.memory' },
  { key: 'chronicle', labelKey: 'projectIndex.origin.chronicle' },
];

export interface ProjectIndexSettingsPanelProps {
  projectId: string;
}

function ProjectIndexOriginsGrid({ byOrigin }: { byOrigin: Record<OriginKey, OriginCounts> }) {
  return (
    <div className={styles.originGrid}>
      {ORIGIN_ITEMS.map(({ key, labelKey }) => {
        const counts = byOrigin[key];
        return (
          <div key={key} className={styles.originCard}>
            <div className={styles.originHeader}>
              <Text as="span" size={12} weight={600}>
                {uiText(labelKey as never)}
              </Text>
              <span className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-2)' }}>
                {counts.indexed}/{counts.total}
              </span>
            </div>
            <div className={styles.originStats}>
              <span>{uiText('projectIndex.origin.indexed', { count: counts.indexed })}</span>
              {counts.pending > 0 ? <Chip tone="accent">{uiText('projectIndex.origin.pending', { count: counts.pending })}</Chip> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ProjectIndexQuickSearch({ projectId }: { projectId: string }) {
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const searchQuery = trpc.knowledgeLabsRouter.searchProjectIndex.useQuery(
    { projectId: projectId as never, query: activeQuery, limit: 6 },
    { enabled: Boolean(projectId && activeQuery.trim().length > 1) },
  );

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  const searchData = searchQuery.data;
  const citations = searchData?.citations;

  return (
    <>
      <form className={styles.searchBar} onSubmit={handleSubmit}>
        <input
          className={`${INPUT_CLASS} ${styles.searchInput}`}
          aria-label={uiText('projectIndex.search.aria')}
          placeholder={uiText('projectIndex.search.placeholder')}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="default"
          disabled={searchInput.trim().length < 2 || searchQuery.isFetching}
          leftIcon={<Icon name="Search" size="sm" />}
        >
          {uiText('projectIndex.search.action')}
        </Button>
      </form>
      {activeQuery && searchData && citations ? (
        citations.length === 0 ? (
          <InlineStatus compact>{uiText('projectIndex.search.empty')}</InlineStatus>
        ) : (
          <div className={styles.hitsList}>
            {citations.map((citation) => (
              <div key={citation.chunkId} className={styles.hitCard}>
                <div className={styles.hitMeta}>
                  <strong>{citation.sourceTitle}</strong>
                  <span className="lk-mono">{`${searchData.degradedMode} · ${citation.score.toFixed(3)}`}</span>
                </div>
                <p className={styles.hitSnippet}>{citation.content}</p>
              </div>
            ))}
          </div>
        )
      ) : null}
    </>
  );
}

function ProjectIndexFeedback({
  reindexResult,
  reindexError,
  updateError,
}: {
  reindexResult?: { created: number; updated: number; skipped: number; processed: number } | null;
  reindexError?: string | null;
  updateError?: string | null;
}) {
  return (
    <>
      {reindexResult ? (
        <InlineStatus tone="success" compact>
          {uiText('projectIndex.reindexResult', reindexResult)}
        </InlineStatus>
      ) : null}
      {reindexError ? (
        <InlineStatus tone="error" compact>
          {reindexError}
        </InlineStatus>
      ) : null}
      {updateError ? (
        <InlineStatus tone="error" compact>
          {updateError}
        </InlineStatus>
      ) : null}
    </>
  );
}

interface ProjectIndexStatusData {
  readonly enabled: boolean;
  readonly autoIngestConversations: boolean;
  readonly retrievalMode: 'hybrid' | 'lexical';
  readonly embeddingModel: string | null;
  readonly embeddingDimension: number | null;
  readonly totalSources: number;
  readonly totalChunks: number;
  readonly staleSources: number;
  readonly lastIndexedAt: string | null;
  readonly byOrigin: Record<OriginKey, OriginCounts>;
}

function ProjectIndexStatusBadges({ status }: { status?: ProjectIndexStatusData }) {
  const isPaused = status?.enabled === false;
  const isHybrid = status?.retrievalMode === 'hybrid';
  const retrievalBadgeLabel = isHybrid
    ? uiText('projectIndex.mode.hybrid', {
        model: status.embeddingModel ?? 'ONNX',
        dim: status.embeddingDimension ? ` · ${status.embeddingDimension}d` : '',
      })
    : uiText('projectIndex.mode.lexical');

  return (
    <Inline gap={6} align="center" wrap>
      <Chip tone={isPaused ? 'default' : 'ok'}>{uiText(isPaused ? 'projectIndex.status.paused' : 'projectIndex.status.active')}</Chip>
      <Chip tone={isHybrid ? 'info' : 'default'} className="lk-mono">
        {retrievalBadgeLabel}
      </Chip>
    </Inline>
  );
}

function ProjectIndexBody({
  projectId,
  status,
  isUpdating,
  isReindexing,
  reindexResult,
  reindexError,
  updateError,
  onToggle,
  onReindex,
  onOpenEmbeddings,
}: {
  projectId: string;
  status: ProjectIndexStatusData;
  isUpdating: boolean;
  isReindexing: boolean;
  reindexResult?: { created: number; updated: number; skipped: number; processed: number } | null;
  reindexError?: string | null;
  updateError?: string | null;
  onToggle: (patch: { enabled?: boolean; autoIngestConversations?: boolean }) => void;
  onReindex: () => void;
  onOpenEmbeddings: () => void;
}) {
  return (
    <>
      <ProjectIndexOriginsGrid byOrigin={status.byOrigin} />
      <Inline gap={12} align="center" wrap>
        <Text as="span" size={11} tone="muted" className="lk-mono">
          {uiText('projectIndex.summary.chunks', { sources: status.totalSources, chunks: status.totalChunks })}
        </Text>
        {status.lastIndexedAt ? (
          <Text as="span" size={11} tone="muted">
            {uiText('projectIndex.summary.lastIndexed', { date: new Date(status.lastIndexedAt).toLocaleString() })}
          </Text>
        ) : null}
      </Inline>
      {status.staleSources > 0 ? (
        <InlineStatus tone="warning" compact>
          {uiText('projectIndex.staleNotice', { count: status.staleSources })}
        </InlineStatus>
      ) : null}
      <div className={styles.togglesRow}>
        <Text as="label" size={12} tone="secondary" className={styles.toggleLabel}>
          <input type="checkbox" checked={status.enabled} disabled={isUpdating} onChange={(event) => onToggle({ enabled: event.target.checked })} />
          {uiText('projectIndex.toggle.enabled')}
        </Text>
        <Text as="label" size={12} tone="secondary" className={styles.toggleLabel}>
          <input
            type="checkbox"
            checked={status.autoIngestConversations}
            disabled={isUpdating}
            onChange={(event) => onToggle({ autoIngestConversations: event.target.checked })}
          />
          {uiText('projectIndex.toggle.autoIngestConversations')}
        </Text>
      </div>
      <Inline gap={8} align="center" wrap>
        <Button type="button" size="sm" variant="primary" disabled={isReindexing} leftIcon={<Icon name="Refresh" size="sm" />} onClick={onReindex}>
          {uiText(isReindexing ? 'projectIndex.action.reindexing' : 'projectIndex.action.reindex')}
        </Button>
        <Button type="button" size="sm" variant="default" leftIcon={<Icon name="Download" size="sm" />} onClick={onOpenEmbeddings}>
          {uiText('projectIndex.action.localEmbeddings')}
        </Button>
      </Inline>
      <ProjectIndexFeedback reindexResult={reindexResult} reindexError={reindexError} updateError={updateError} />
      <hr className={editorialStyles.divider} />
      <ProjectIndexQuickSearch projectId={projectId} />
    </>
  );
}

/**
 * Built-in Project Index configuration panel shown inside Project Settings.
 * Explicitly separates automatic local project indexing (`.agents`, chats, tasks,
 * facts, and history) from user-created Knowledge Labs.
 */
export function ProjectIndexSettingsPanel({ projectId }: ProjectIndexSettingsPanelProps) {
  const [embeddingDialogOpen, setEmbeddingDialogOpen] = useState(false);

  const statusQuery = trpc.knowledgeLabsRouter.getProjectIndexStatus.useQuery(
    { projectId: projectId as never },
    { enabled: Boolean(projectId), staleTime: 10_000 },
  );
  const updateSettings = trpc.knowledgeLabsRouter.updateProjectIndexSettings.useMutation({ onSuccess: () => void statusQuery.refetch() });
  const reindexMutation = trpc.knowledgeLabsRouter.reindexProjectIndex.useMutation({ onSuccess: () => void statusQuery.refetch() });

  const renderContent = () => {
    if (statusQuery.isLoading) return <InlineStatus compact>{uiText('projectIndex.loading')}</InlineStatus>;
    if (statusQuery.isError) {
      return (
        <InlineStatus tone="error" compact>
          {statusQuery.error.message}
        </InlineStatus>
      );
    }
    if (!statusQuery.data) return null;
    return (
      <ProjectIndexBody
        projectId={projectId}
        status={statusQuery.data as ProjectIndexStatusData}
        isUpdating={updateSettings.isPending}
        isReindexing={reindexMutation.isPending}
        reindexResult={reindexMutation.data}
        reindexError={reindexMutation.error?.message}
        updateError={updateSettings.error?.message}
        onToggle={(patch) => updateSettings.mutate({ projectId: projectId as never, ...patch })}
        onReindex={() => reindexMutation.mutate({ projectId: projectId as never })}
        onOpenEmbeddings={() => setEmbeddingDialogOpen(true)}
      />
    );
  };

  return (
    <>
      <EditorialPanel
        eyebrow={uiText('projectIndex.eyebrow')}
        title={uiText('projectIndex.title')}
        description={uiText('projectIndex.description')}
        badge={<ProjectIndexStatusBadges status={statusQuery.data as ProjectIndexStatusData | undefined} />}
      >
        {renderContent()}
      </EditorialPanel>
      <LocalModelDownloadDialog
        open={embeddingDialogOpen}
        slot="embeddings"
        onClose={() => setEmbeddingDialogOpen(false)}
        onActivated={() => void statusQuery.refetch()}
      />
    </>
  );
}
