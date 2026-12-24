import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip, type ChipTone } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { HandoffPlaybookStep } from '@/shared/models/handoff.schema';
import styles from './HandoffSessionsTab.module.css';

interface HandoffSessionItem {
  readonly id: string;
  readonly title: string;
  readonly topologyId: string;
  readonly activePieces: readonly string[];
  readonly outputMode: string;
  readonly status: string;
  readonly turnCount: number;
  readonly actionCount: number;
  readonly transcriptSummary: string;
  readonly timelineJson: string;
  readonly startedAt: Date | string;
  readonly endedAt: Date | string | null;
}

interface HandoffPlaybookItem {
  readonly id: string;
  readonly bundleId: string;
  readonly appName: string;
  readonly intentTitle: string;
  readonly keywords: readonly string[];
  readonly steps: readonly HandoffPlaybookStep[];
  readonly source: 'builtin' | 'learned' | 'user';
  readonly successCount: number;
}

interface SanitizedTimelineEvent {
  readonly seq: number;
  readonly kind: string;
  readonly timestampMs: number;
  readonly detailSummary: string;
}

const TOPOLOGY_LABELS = new Map<string, string>([
  ['unconfigured', 'Unconfigured'],
  ['decisions_only', 'Decisions S1'],
  ['llm_only', 'LLM AX Planner'],
  ['image_only', 'Visual VLM'],
  ['live_only', 'Live Omni'],
  ['decisions_llm', 'Decisions S1 + LLM'],
  ['decisions_image', 'Decisions S1 + Image'],
  ['image_llm', 'LLM + Image'],
  ['decisions_image_llm', 'Decisions + Image + LLM'],
  ['live_decisions', 'Live + Decisions S1'],
  ['live_image', 'Live + Image'],
  ['live_llm', 'Live + LLM'],
  ['full_adaptive', 'Full Adaptive'],
]);

const SENSITIVE_DETAIL_KEYS = new Set(['frameJpegBase64', 'screenshotBase64', 'audioBase64', 'pcm16Base64']);

function matchesSearch(fields: ReadonlyArray<string | null | undefined>, needle: string): boolean {
  if (!needle) return true;
  return fields.filter(Boolean).join(' ').toLowerCase().includes(needle);
}

function formatPieceName(piece: string): string {
  switch (piece) {
    case 'decisions':
      return uiText('handoff.piece.decisions');
    case 'llm':
      return uiText('handoff.piece.llm');
    case 'image':
      return uiText('handoff.piece.image');
    case 'voiceStt':
      return uiText('handoff.piece.voiceStt');
    case 'voiceTts':
      return uiText('handoff.piece.voiceTts');
    case 'live':
      return uiText('handoff.piece.live');
    default:
      return piece;
  }
}

function statusTone(status: string): ChipTone {
  if (status === 'completed' || status === 'ready') return 'ok';
  if (status === 'error') return 'err';
  if (status === 'acting' || status === 'thinking' || status === 'listening' || status === 'confirming') return 'run';
  return 'default';
}

function sourceBadge(source: HandoffPlaybookItem['source']): { label: string; tone: ChipTone } {
  if (source === 'builtin') return { label: uiText('handoff.playbooks.source.builtin'), tone: 'default' };
  if (source === 'learned') return { label: uiText('handoff.playbooks.source.learned'), tone: 'info' };
  return { label: uiText('handoff.playbooks.source.user'), tone: 'ok' };
}

function summarizeEventDetail(detail: unknown): string {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(detail as Record<string, unknown>)) {
    if (SENSITIVE_DETAIL_KEYS.has(key) || value === undefined || value === null) continue;
    const formatted = typeof value === 'string' ? value : JSON.stringify(value);
    parts.push(`${key}=${formatted.slice(0, 80)}`);
  }
  return parts.join(' · ');
}

function parseSanitizedTimeline(timelineJson: string): SanitizedTimelineEvent[] {
  try {
    const parsed: unknown = JSON.parse(timelineJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry, idx) => ({
        seq: typeof entry.seq === 'number' ? entry.seq : idx + 1,
        kind: typeof entry.kind === 'string' ? entry.kind : 'event',
        timestampMs: typeof entry.timestampMs === 'number' ? entry.timestampMs : 0,
        detailSummary: summarizeEventDetail(entry.detail),
      }));
  } catch {
    return [];
  }
}

function formatStepSummary(step: HandoffPlaybookStep): string {
  if (step.kind === 'press_key') {
    const combo = [...(step.modifiers ?? []), step.key ?? ''].filter(Boolean).join('+');
    return combo || 'press_key';
  }
  if (step.kind === 'type_text') return `type "${step.textTemplate ?? ''}"`;
  if (step.queryText) return `${step.kind} "${step.queryText}"`;
  return step.kind;
}

function parseCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function SessionCard({
  session,
  expanded,
  onToggleTimeline,
  onDelete,
}: {
  session: HandoffSessionItem;
  expanded: boolean;
  onToggleTimeline: () => void;
  onDelete: () => void;
}) {
  const timeline = useMemo(() => (expanded ? parseSanitizedTimeline(session.timelineJson) : []), [expanded, session.timelineJson]);
  const topologyLabel = TOPOLOGY_LABELS.get(session.topologyId) ?? session.topologyId;

  return (
    <article className={styles.card}>
      <Inline justify="between" align="start" gap={8}>
        <div>
          <Text as="h3" size={13} weight={600}>
            {session.title}
          </Text>
          <div className={styles.meta}>
            <span>{session.outputMode}</span>
            <span>{uiText('handoff.sessions.turnsCount', { count: session.turnCount })}</span>
            <span>{uiText('handoff.sessions.actionsCount', { count: session.actionCount })}</span>
            <span>{new Date(session.startedAt).toLocaleString(UI_LOCALE)}</span>
          </div>
        </div>
        <Inline gap={4} wrap>
          <Chip tone="info">{topologyLabel}</Chip>
          <Chip tone={statusTone(session.status)}>{session.status}</Chip>
        </Inline>
      </Inline>

      {session.activePieces.length > 0 ? (
        <Inline gap={4} wrap>
          {session.activePieces.map((piece) => (
            <Chip key={piece} tone="default">
              {formatPieceName(piece)}
            </Chip>
          ))}
        </Inline>
      ) : null}

      {session.transcriptSummary ? <div className={styles.excerpt}>{session.transcriptSummary}</div> : null}

      {expanded ? (
        <div className={styles.timelineBox}>
          {timeline.length > 0 ? (
            <ol className={styles.timelineList}>
              {timeline.map((event) => (
                <li key={`${event.seq}-${event.timestampMs}-${event.kind}`} className={styles.timelineRow}>
                  <span className={styles.mono}>{event.timestampMs > 0 ? new Date(event.timestampMs).toLocaleTimeString(UI_LOCALE) : `#${event.seq}`}</span>
                  <strong>{event.kind}</strong>
                  {event.detailSummary ? <span>{event.detailSummary}</span> : null}
                </li>
              ))}
            </ol>
          ) : (
            <Text size={11} tone="secondary">
              {uiText('handoff.sessions.timelineEmpty')}
            </Text>
          )}
        </div>
      ) : null}

      <Inline gap={6} wrap>
        <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={onToggleTimeline}>
          {expanded ? uiText('handoff.sessions.hideTimeline') : uiText('handoff.sessions.showTimeline')}
        </Button>
        <Button size="sm" variant="ghost" aria-label={uiText('handoff.sessions.deleteAria', { title: session.title })} onClick={onDelete}>
          <Icon name="Trash" size="sm" />
        </Button>
      </Inline>
    </article>
  );
}

function AddPlaybookForm({
  saving,
  onSubmit,
  onCancel,
}: {
  saving: boolean;
  onSubmit: (payload: { bundleId: string; appName: string; intentTitle: string; keywords: string[]; steps: HandoffPlaybookStep[] }) => void;
  onCancel: () => void;
}) {
  const [bundleId, setBundleId] = useState('');
  const [appName, setAppName] = useState('');
  const [intentTitle, setIntentTitle] = useState('');
  const [keywords, setKeywords] = useState('');
  const [shortcutKey, setShortcutKey] = useState('');
  const [modifiers, setModifiers] = useState('command');
  const [stepNote, setStepNote] = useState('');

  const canSave = Boolean(bundleId.trim() && appName.trim() && intentTitle.trim() && shortcutKey.trim()) && !saving;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const parsedModifiers = parseCommaList(modifiers);
    const trimmedNote = stepNote.trim();
    onSubmit({
      bundleId: bundleId.trim(),
      appName: appName.trim(),
      intentTitle: intentTitle.trim(),
      keywords: parseCommaList(keywords),
      steps: [
        {
          kind: 'press_key',
          key: shortcutKey.trim(),
          ...(parsedModifiers.length > 0 ? { modifiers: parsedModifiers } : {}),
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
      ],
    });
  };

  return (
    <form className={styles.formPanel} onSubmit={handleSubmit}>
      <Text as="h3" size={13} weight={600}>
        {uiText('handoff.playbooks.formTitle')}
      </Text>
      <div className={styles.formGrid}>
        <FormField
          label={uiText('handoff.playbooks.bundleIdLabel')}
          placeholder="com.tinyspeck.slackmacgap"
          value={bundleId}
          onChange={(e) => setBundleId(e.target.value)}
          required
        />
        <FormField label={uiText('handoff.playbooks.appNameLabel')} placeholder="Slack" value={appName} onChange={(e) => setAppName(e.target.value)} required />
        <FormField
          label={uiText('handoff.playbooks.intentTitleLabel')}
          placeholder="Quick switcher"
          value={intentTitle}
          onChange={(e) => setIntentTitle(e.target.value)}
          required
        />
        <FormField
          label={uiText('handoff.playbooks.keywordsLabel')}
          placeholder="channel, dm, switch"
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
        />
        <FormField
          label={uiText('handoff.playbooks.shortcutKeyLabel')}
          placeholder="k"
          value={shortcutKey}
          onChange={(e) => setShortcutKey(e.target.value)}
          required
        />
        <FormField
          label={uiText('handoff.playbooks.shortcutModifiersLabel')}
          placeholder="command, shift"
          value={modifiers}
          onChange={(e) => setModifiers(e.target.value)}
        />
        <FormField
          label={uiText('handoff.playbooks.stepNoteLabel')}
          placeholder="Open quick switcher"
          value={stepNote}
          onChange={(e) => setStepNote(e.target.value)}
        />
      </div>
      <Inline gap={8}>
        <Button type="submit" size="sm" variant="primary" disabled={!canSave}>
          {uiText('handoff.playbooks.save')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {uiText('handoff.playbooks.cancelAdd')}
        </Button>
      </Inline>
    </form>
  );
}

function PlaybookCard({ playbook, onDelete }: { playbook: HandoffPlaybookItem; onDelete: () => void }) {
  const badge = sourceBadge(playbook.source);

  return (
    <article className={styles.card}>
      <Inline justify="between" align="start" gap={8}>
        <div>
          <Text as="h4" size={13} weight={600}>
            {playbook.intentTitle}
          </Text>
          {playbook.keywords.length > 0 ? <div className={styles.meta}>{playbook.keywords.join(' · ')}</div> : null}
        </div>
        <Inline gap={4}>
          <Chip tone={badge.tone}>{badge.label}</Chip>
          {playbook.source !== 'builtin' ? (
            <Button size="sm" variant="ghost" aria-label={uiText('handoff.playbooks.deleteAria', { title: playbook.intentTitle })} onClick={onDelete}>
              <Icon name="Trash" size="sm" />
            </Button>
          ) : null}
        </Inline>
      </Inline>

      <ol className={styles.stepsList}>
        {playbook.steps.map((step, idx) => (
          <li key={`${playbook.id}-${step.kind}-${step.key ?? step.queryText ?? idx}`} className={styles.stepItem}>
            <span className={styles.stepBadge}>{formatStepSummary(step)}</span>
            {step.note ? <span>{step.note}</span> : null}
          </li>
        ))}
      </ol>
    </article>
  );
}

function SessionsSubView({
  loading,
  sessions,
  expandedId,
  onToggleTimeline,
  onDelete,
}: {
  loading: boolean;
  sessions: readonly HandoffSessionItem[];
  expandedId: string | null;
  onToggleTimeline: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (loading) return <InlineStatus compact>{uiText('handoff.sessions.loading')}</InlineStatus>;
  if (sessions.length === 0) {
    return <EmptyState icon="Zap" title={uiText('handoff.sessions.emptyTitle')} description={uiText('handoff.sessions.emptyDescription')} density="panel" />;
  }
  return (
    <div className={styles.grid}>
      {sessions.map((session) => (
        <SessionCard
          key={session.id}
          session={session}
          expanded={expandedId === session.id}
          onToggleTimeline={() => onToggleTimeline(session.id)}
          onDelete={() => onDelete(session.id)}
        />
      ))}
    </div>
  );
}

interface PlaybookGroup {
  readonly appName: string;
  readonly bundleId: string;
  readonly items: HandoffPlaybookItem[];
}

function groupPlaybooksByBundle(playbooks: readonly HandoffPlaybookItem[]): PlaybookGroup[] {
  const groups = new Map<string, PlaybookGroup>();
  for (const item of playbooks) {
    const existing = groups.get(item.bundleId);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.set(item.bundleId, { appName: item.appName, bundleId: item.bundleId, items: [item] });
    }
  }
  return [...groups.values()];
}

function PlaybooksGroupList({ loading, groups, onDelete }: { loading: boolean; groups: readonly PlaybookGroup[]; onDelete: (id: string) => void }) {
  if (loading) return <InlineStatus compact>{uiText('handoff.playbooks.loading')}</InlineStatus>;
  if (groups.length === 0) {
    return <EmptyState icon="Book" title={uiText('handoff.playbooks.emptyTitle')} description={uiText('handoff.playbooks.emptyDescription')} density="panel" />;
  }
  return (
    <Stack gap={16}>
      {groups.map((group) => (
        <section key={group.bundleId} className={styles.playbookGroup}>
          <div className={styles.groupHeader}>
            <Inline gap={8} wrap>
              <Text as="h3" size={13} weight={600}>
                {group.appName}
              </Text>
              <span className={styles.mono}>{group.bundleId}</span>
            </Inline>
            <Chip tone="default">{group.items.length}</Chip>
          </div>
          <div className={styles.grid}>
            {group.items.map((playbook) => (
              <PlaybookCard key={playbook.id} playbook={playbook} onDelete={() => onDelete(playbook.id)} />
            ))}
          </div>
        </section>
      ))}
    </Stack>
  );
}

function PlaybooksSubView({
  loading,
  playbooks,
  allApps,
  bundleFilter,
  onBundleFilterChange,
  showAddForm,
  onToggleAddForm,
  saving,
  onCreate,
  onDelete,
}: {
  loading: boolean;
  playbooks: readonly HandoffPlaybookItem[];
  allApps: readonly { readonly bundleId: string; readonly appName: string }[];
  bundleFilter: string;
  onBundleFilterChange: (value: string) => void;
  showAddForm: boolean;
  onToggleAddForm: () => void;
  saving: boolean;
  onCreate: (payload: { bundleId: string; appName: string; intentTitle: string; keywords: string[]; steps: HandoffPlaybookStep[] }) => void;
  onDelete: (id: string) => void;
}) {
  const grouped = useMemo(() => groupPlaybooksByBundle(playbooks), [playbooks]);

  return (
    <Stack gap={12}>
      <div className={styles.filterRow}>
        <div className={styles.filterSelectWrap}>
          <FormSelect label={uiText('handoff.playbooks.filterByApp')} value={bundleFilter} onChange={(e) => onBundleFilterChange(e.target.value)}>
            <option value="">{uiText('handoff.playbooks.allApps')}</option>
            {allApps.map((app) => (
              <option key={app.bundleId} value={app.bundleId}>
                {app.appName} ({app.bundleId})
              </option>
            ))}
          </FormSelect>
        </div>

        <Button size="sm" variant={showAddForm ? 'default' : 'primary'} onClick={onToggleAddForm}>
          <Icon name={showAddForm ? 'X' : 'Plus'} size="sm" />
          {showAddForm ? uiText('handoff.playbooks.cancelAdd') : uiText('handoff.playbooks.addToggle')}
        </Button>
      </div>

      {showAddForm ? <AddPlaybookForm saving={saving} onSubmit={onCreate} onCancel={onToggleAddForm} /> : null}

      <PlaybooksGroupList loading={loading} groups={grouped} onDelete={onDelete} />
    </Stack>
  );
}

export function HandoffSessionsTab({ query }: { query: string }) {
  const [subTab, setSubTab] = useState<'sessions' | 'playbooks'>('sessions');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [bundleFilter, setBundleFilter] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const sessionsQuery = trpc.handoffRouter.listSessions.useQuery({ limit: 80 });
  const playbooksQuery = trpc.handoffRouter.listPlaybooks.useQuery(undefined);

  const deleteSession = trpc.handoffRouter.deleteSession.useMutation({
    onSuccess: () => void sessionsQuery.refetch(),
  });
  const upsertPlaybook = trpc.handoffRouter.upsertPlaybook.useMutation({
    onSuccess: () => {
      setShowAddForm(false);
      void playbooksQuery.refetch();
    },
  });
  const deletePlaybook = trpc.handoffRouter.deletePlaybook.useMutation({
    onSuccess: () => void playbooksQuery.refetch(),
  });

  const needle = query.trim().toLowerCase();

  const sessions = useMemo(
    () =>
      ((sessionsQuery.data ?? []) as HandoffSessionItem[]).filter((session) =>
        matchesSearch([session.title, session.topologyId, session.outputMode, session.status, session.transcriptSummary, ...session.activePieces], needle),
      ),
    [sessionsQuery.data, needle],
  );

  const allPlaybooks = (playbooksQuery.data ?? []) as HandoffPlaybookItem[];

  const allApps = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of allPlaybooks) {
      if (!map.has(item.bundleId)) map.set(item.bundleId, item.appName);
    }
    return [...map.entries()].map(([bundleId, appName]) => ({ bundleId, appName })).sort((a, b) => a.appName.localeCompare(b.appName));
  }, [allPlaybooks]);

  const filteredPlaybooks = useMemo(
    () =>
      allPlaybooks.filter((item) => {
        if (bundleFilter && item.bundleId !== bundleFilter) return false;
        return matchesSearch([item.appName, item.bundleId, item.intentTitle, ...item.keywords, ...item.steps.map((s) => s.note)], needle);
      }),
    [allPlaybooks, bundleFilter, needle],
  );

  return (
    <div className={styles.container}>
      <div className={styles.subTabs}>
        <Inline gap={8} wrap>
          <Button size="sm" variant={subTab === 'sessions' ? 'primary' : 'default'} aria-pressed={subTab === 'sessions'} onClick={() => setSubTab('sessions')}>
            {uiText('handoff.library.sessionsSubtab', { count: sessions.length })}
          </Button>
          <Button
            size="sm"
            variant={subTab === 'playbooks' ? 'primary' : 'default'}
            aria-pressed={subTab === 'playbooks'}
            onClick={() => setSubTab('playbooks')}
          >
            {uiText('handoff.library.playbooksSubtab', { count: filteredPlaybooks.length })}
          </Button>
        </Inline>
      </div>

      {subTab === 'sessions' ? (
        <SessionsSubView
          loading={sessionsQuery.isLoading}
          sessions={sessions}
          expandedId={expandedSessionId}
          onToggleTimeline={(id) => setExpandedSessionId((cur) => (cur === id ? null : id))}
          onDelete={(id) => deleteSession.mutate({ id })}
        />
      ) : (
        <PlaybooksSubView
          loading={playbooksQuery.isLoading}
          playbooks={filteredPlaybooks}
          allApps={allApps}
          bundleFilter={bundleFilter}
          onBundleFilterChange={setBundleFilter}
          showAddForm={showAddForm}
          onToggleAddForm={() => setShowAddForm((open) => !open)}
          saving={upsertPlaybook.isPending}
          onCreate={(payload) => upsertPlaybook.mutate(payload)}
          onDelete={(id) => deletePlaybook.mutate({ id })}
        />
      )}
    </div>
  );
}
