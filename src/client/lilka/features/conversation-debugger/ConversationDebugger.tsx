import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CognitiveOperationDetails, cognitiveEventPresentation } from '@/client/lilka/components/molecules/CognitiveOperationDetails';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { HookExecutionInspection } from '@/client/lilka/features/hooks';

type DebugEvent = {
  id: string;
  sequence: number;
  type: string;
  source?: string | null;
  status?: string | null;
  actorId?: string | null;
  modelCallId?: string | null;
  stepId?: string | null;
  toolCallId?: string | null;
  spanId?: string | null;
  parentSpanId?: string | null;
  payload?: Record<string, unknown> | null;
  occurredAt: string | Date;
  ingestedAt?: string | Date | null;
  createdAt: string | Date;
};

export type ConversationDebuggerProps = {
  projectId: string;
  conversationId?: string;
  taskId?: string;
  executionId?: string;
  compact?: boolean;
  onClose?: () => void;
};

const ROW_HEIGHT = 52;
const PAGE_SIZE = 200;
const MAX_BUFFERED_EVENTS = 500;
const ACTIVE_POLL_INTERVAL_MS = 1_000;
const RUN_DISCOVERY_POLL_INTERVAL_MS = 5_000;
const CATEGORY_PREFIXES: Record<string, string[]> = {
  model: ['model.'],
  reasoning: ['reasoning.', 'response.reasoning'],
  tool: ['tool.'],
  message: ['message.', 'response.text'],
  compaction: ['context.compact', 'checkpoint.'],
  workflow: ['task.', 'step.'],
  error: ['error', 'failed'],
};
type DebugCategory = 'model' | 'reasoning' | 'tool' | 'message' | 'compaction' | 'workflow' | 'error' | 'system';

function categoryFor(type: string): string {
  if (type === 'cognitive.operation') return uiText('cognitive.events.category');
  return Object.entries(CATEGORY_PREFIXES).find(([, prefixes]) => prefixes.some((prefix) => type.includes(prefix)))?.[0] ?? 'system';
}

function formatTime(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return uiText('console.unavailable.e451e5');
  return date.toLocaleTimeString(UI_LOCALE, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 });
}

function summaryOf(event: DebugEvent): string {
  const cognitive = cognitiveEventPresentation(event);
  if (cognitive) return cognitive.summary;
  const payload = event.payload ?? {};
  const candidate = payload.summary ?? payload.toolName ?? payload.message ?? payload.text ?? payload.error;
  if (typeof candidate === 'string') return candidate;
  return event.toolCallId ? `tool ${event.toolCallId}` : (event.source ?? event.actorId ?? uiText('components.persisted.event.1dfc46'));
}

function download(filename: string, content: string, contentType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: contentType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function debuggerEventPollInterval(follow: boolean, documentVisible: boolean, executionStatus: string | null): number | false {
  if (!follow || !documentVisible || (executionStatus !== null && executionStatus !== 'running')) return false;
  return ACTIVE_POLL_INTERVAL_MS;
}

function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

const mono: CSSProperties = { fontFamily: 'var(--lk-ff-mono)', fontSize: 10.5 };

export function ConversationDebugger({ projectId, conversationId, taskId, executionId, compact = false, onClose }: ConversationDebuggerProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [follow, setFollow] = useState(true);
  const [events, setEvents] = useState<DebugEvent[]>([]);
  const [runsCursor, setRunsCursor] = useState<string | undefined>();
  const [discoveredRuns, setDiscoveredRuns] = useState<Array<{ id: string; status: string }>>([]);
  const [request, setRequest] = useState<{ mode: 'tail' | 'live' | 'history' | 'recovery'; sequence: number }>({
    mode: 'tail',
    sequence: Number.MAX_SAFE_INTEGER,
  });
  const [canLoadOlder, setCanLoadOlder] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [activeExecutionId, setActiveExecutionId] = useState<string | null>(executionId ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [executionStatus, setExecutionStatus] = useState<string | null>(null);
  const documentVisible = useDocumentVisible();
  const viewportRef = useRef<HTMLDivElement>(null);
  const processedPageRef = useRef<string | null>(null);
  const runs = trpc.executionTraceRouter.listExecutionRuns.useQuery(
    { projectId, ...(taskId ? { taskId } : { conversationId: conversationId as string }), cursor: runsCursor, limit: 50 },
    {
      enabled: Boolean(projectId && !executionId && (conversationId || taskId)),
      refetchInterval: (query) =>
        follow && documentVisible && query.state.data?.runs.some((run) => run.status === 'running') ? RUN_DISCOVERY_POLL_INTERVAL_MS : false,
    },
  );
  const queryInput = {
    projectId,
    executionId: activeExecutionId as string,
    ...(request.mode === 'tail' || request.mode === 'history' ? { beforeSequence: request.sequence, afterSequence: 0 } : { afterSequence: request.sequence }),
    limit: PAGE_SIZE,
    search: search.trim() || undefined,
    category: category === 'all' || category === 'cognitive' ? undefined : (category as DebugCategory),
    types: category === 'cognitive' ? ['cognitive.operation'] : undefined,
  };
  const page = trpc.executionTraceRouter.listExecutionEvents.useQuery(queryInput, {
    enabled: Boolean(projectId && activeExecutionId),
    refetchInterval: debuggerEventPollInterval(follow, documentVisible, executionStatus),
  });
  const exportQuery = trpc.executionTraceRouter.exportExecutionEvents.useQuery(
    {
      projectId,
      executionId: activeExecutionId as string,
      search: search || undefined,
      category: category === 'all' || category === 'cognitive' ? undefined : (category as DebugCategory),
      types: category === 'cognitive' ? ['cognitive.operation'] : undefined,
    },
    { enabled: false },
  );
  const detail = trpc.executionTraceRouter.getExecutionEventDetail.useQuery(
    { projectId, executionId: activeExecutionId as string, eventId: selectedId as string },
    { enabled: Boolean(projectId && activeExecutionId && selectedId) },
  );

  useEffect(() => {
    const discovered = executionId ?? discoveredRuns[0]?.id ?? null;
    if (discovered && discovered !== activeExecutionId) {
      setActiveExecutionId(discovered);
      setEvents([]);
      setSelectedId(null);
      setRequest({ mode: 'tail', sequence: Number.MAX_SAFE_INTEGER });
      processedPageRef.current = null;
    }
  }, [activeExecutionId, discoveredRuns, executionId]);

  useEffect(() => {
    if (!runs.data) return;
    setDiscoveredRuns((current) => {
      const merged = new Map(current.map((run) => [run.id, run]));
      for (const run of runs.data.runs) merged.set(run.id, run);
      const next = [...merged.values()];
      return next.length === current.length && next.every((run, index) => run.id === current[index]?.id && run.status === current[index]?.status)
        ? current
        : next;
    });
  }, [runs.data]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: locator changes must clear the accumulated durable cursor.
  useEffect(() => {
    setEvents([]);
    setSelectedId(null);
    setActiveExecutionId(executionId ?? null);
    setDiscoveredRuns([]);
    setRunsCursor(undefined);
    setRequest({ mode: 'tail', sequence: Number.MAX_SAFE_INTEGER });
    setCanLoadOlder(false);
    setRecoveryNotice(null);
    setExecutionStatus(null);
    processedPageRef.current = null;
  }, [conversationId, executionId, projectId, taskId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: filter changes start a new server-side paging epoch.
  useEffect(() => {
    setEvents([]);
    setSelectedId(null);
    setRequest({ mode: 'tail', sequence: Number.MAX_SAFE_INTEGER });
    setCanLoadOlder(false);
    setRecoveryNotice(null);
    processedPageRef.current = null;
  }, [category, search]);

  useEffect(() => {
    if (!page.data) return;
    setExecutionStatus(page.data.execution.status ?? null);
    const incoming = page.data.events as DebugEvent[];
    const pageSignature = `${request.mode}:${request.sequence}:${incoming[0]?.sequence ?? 'empty'}:${incoming.at(-1)?.sequence ?? 'empty'}:${page.data.gapDetected}:${page.data.recoverySequence}`;
    if (processedPageRef.current === pageSignature) return;
    processedPageRef.current = pageSignature;
    if (page.data.gapDetected && request.mode === 'live') {
      const recoverySequence = page.data.recoverySequence;
      setEvents([]);
      setSelectedId(null);
      setRecoveryNotice(
        recoverySequence === null
          ? uiText('conversation-debugger.could.not.reconcile.the.journal.reload.the.run.c49d0c')
          : uiText('conversation-debugger.gap.reconciled.from.event.earlier.events.are.no.395ec8', { value0: recoverySequence }),
      );
      if (recoverySequence !== null) setRequest({ mode: 'recovery', sequence: Math.max(0, recoverySequence - 1) });
      return;
    }
    setEvents((current) => {
      const merged = new Map(current.map((event) => [event.id, event]));
      for (const event of incoming) merged.set(event.id, event);
      const ordered = [...merged.values()].sort((left, right) => left.sequence - right.sequence);
      return ordered.slice(Math.max(0, ordered.length - MAX_BUFFERED_EVENTS));
    });
    if (incoming.length > 0) setSelectedId((current) => current ?? incoming[0].id);
    if (request.mode === 'tail' || request.mode === 'history') setCanLoadOlder(page.data.hasMore);
    if (request.mode !== 'live') {
      const last = incoming.at(-1)?.sequence ?? page.data.latestSequence;
      setRequest({ mode: 'live', sequence: last });
    }
  }, [page.data, request.mode, request.sequence]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: appended event count is the follow-scroll trigger.
  useEffect(() => {
    if (!follow || !viewportRef.current) return;
    viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
  }, [events.length, follow]);

  const visible = events;
  const selected = visible.find((event) => event.id === selectedId) ?? null;
  const viewportHeight = compact ? 330 : 470;
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 5);
  const end = Math.min(visible.length, start + Math.ceil(viewportHeight / ROW_HEIGHT) + 10);
  const rendered = visible.slice(start, end);

  const handleExport = async () => {
    const result = await exportQuery.refetch();
    if (result.data) download(result.data.filename, result.data.content, result.data.contentType);
  };

  return (
    <section
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        height: '100%',
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        overflow: 'hidden',
        background: 'var(--lk-bg)',
      }}
    >
      <header style={{ display: 'flex', gap: 7, alignItems: 'center', padding: 8, borderBottom: '1px solid var(--lk-border)', flexWrap: 'wrap' }}>
        <Icon name="Console" size="sm" />
        <strong style={{ fontSize: 12 }}>{uiText('conversation-debugger.conversation.inspector.21d51c')}</strong>
        {!executionId && discoveredRuns.length > 0 && (
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('conversation-debugger.inspected.run.b1e21d')}
            value={activeExecutionId ?? ''}
            onChange={(event) => {
              setActiveExecutionId(event.target.value);
              setEvents([]);
              setSelectedId(null);
              setRequest({ mode: 'tail', sequence: Number.MAX_SAFE_INTEGER });
              setCanLoadOlder(false);
              setRecoveryNotice(null);
              processedPageRef.current = null;
            }}
            style={{
              height: 28,
              maxWidth: 190,
              border: '1px solid var(--lk-border)',
              borderRadius: 6,
              background: 'var(--lk-bg-2)',
              color: 'var(--lk-fg)',
              fontSize: 11,
            }}
          >
            {discoveredRuns.map((run, index) => (
              <option key={run.id} value={run.id}>
                {index === 0 ? uiText('components.latest.6848d4') : uiText('conversation-debugger.run.19c432', { value0: index + 1 })} · {run.status}
              </option>
            ))}
          </select>
        )}
        {!executionId && runs.data?.nextCursor && (
          <Button variant="ghost" size="sm" onClick={() => setRunsCursor(runs.data?.nextCursor ?? undefined)} disabled={runs.isFetching}>
            {uiText('conversation-debugger.more.runs.47ac7f')}
            {discoveredRuns.length}/{runs.data.totalCount})
          </Button>
        )}
        <input
          aria-label={uiText('components.search.events.3155d7')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={uiText('conversation-debugger.search.type.tool.id.or.json.e5ef5c')}
          style={{
            flex: '1 1 210px',
            minWidth: 140,
            height: 28,
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg)',
            padding: '0 9px',
            fontSize: 11,
          }}
        />
        <select
          className="lk-select lk-control-compact"
          aria-label={uiText('components.filter.category.e12a4a')}
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          style={{ height: 28, border: '1px solid var(--lk-border)', borderRadius: 6, background: 'var(--lk-bg-2)', color: 'var(--lk-fg)', fontSize: 11 }}
        >
          <option value="all">{uiText('components.all.b3bafc')}</option>
          <option value="message">{uiText('conversation-debugger.messages.d3b297')}</option>
          <option value="cognitive">{uiText('cognitive.events.category')}</option>
          <option value="model">{uiText('console.model.b3a01b')}</option>
          <option value="reasoning">{uiText('components.reasoning.b25905')}</option>
          <option value="tool">Tools</option>
          <option value="compaction">{uiText('conversation-debugger.compression.c17feb')}</option>
          <option value="workflow">Workflow</option>
          <option value="error">{uiText('components.errors.009530')}</option>
          <option value="system">{uiText('components.system.c00416')}</option>
        </select>
        <Button variant={follow ? 'default' : 'ghost'} size="sm" onClick={() => setFollow((value) => !value)}>
          {follow ? uiText('components.following.4762ff') : uiText('components.paused.7f7e6f')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void handleExport()} disabled={exportQuery.isFetching}>
          {uiText('conversation-debugger.export.9a8523')}
        </Button>
        {onClose && (
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('conversation-debugger.close.inspector.ce9bab')} onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        )}
      </header>
      <div role="status" aria-live="polite" style={{ padding: '5px 9px', borderBottom: '1px solid var(--lk-divider)', color: 'var(--lk-fg-3)', ...mono }}>
        {visible.length} / {page.data?.totalCount ?? events.length} {uiText('components.filtered.events.e971e9')}{' '}
        {page.data?.execution.status ?? (page.isLoading ? uiText('conversation-debugger.loading.5821e6') : uiText('console.unavailable.e451e5'))} · watermark #
        {page.data?.latestSequence ?? 0}
        {request.mode === 'recovery' ? uiText('components.reconciling.gap.776006') : ''}
      </div>
      <HookExecutionInspection projectId={projectId} />
      {recoveryNotice && (
        <div role="alert" style={{ padding: '6px 9px', color: 'var(--lk-warn)', fontSize: 11 }}>
          {recoveryNotice}
        </div>
      )}
      {page.isError && (
        <div role="alert" style={{ padding: 12, color: 'var(--lk-err)', fontSize: 12 }}>
          {page.error.message}
        </div>
      )}
      {!page.isLoading && !page.data && (
        <div style={{ padding: 16, color: 'var(--lk-fg-3)', fontSize: 12 }}>
          {uiText('conversation-debugger.no.persisted.journal.was.found.for.this.run.c2f369')}
        </div>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: compact ? 'minmax(0, 1fr)' : 'minmax(280px, 42%) minmax(0, 1fr)',
          minHeight: 0,
          flex: 1,
        }}
      >
        <div
          ref={viewportRef}
          onScroll={(event) => {
            setScrollTop(event.currentTarget.scrollTop);
            if (event.currentTarget.scrollTop + event.currentTarget.clientHeight < event.currentTarget.scrollHeight - ROW_HEIGHT) setFollow(false);
          }}
          style={{
            overflow: 'auto',
            height: viewportHeight,
            borderRight: '1px solid var(--lk-border)',
            position: 'relative',
            display: compact && selected ? 'none' : 'block',
          }}
          role="listbox"
          aria-label={uiText('conversation-debugger.execution.events.84e208')}
          aria-activedescendant={selectedId ? `debug-event-${selectedId}` : undefined}
          tabIndex={0}
          onKeyDown={(keyboardEvent) => {
            if (!visible.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(keyboardEvent.key)) return;
            keyboardEvent.preventDefault();
            const current = Math.max(
              0,
              visible.findIndex((event) => event.id === selectedId),
            );
            const next =
              keyboardEvent.key === 'Home'
                ? 0
                : keyboardEvent.key === 'End'
                  ? visible.length - 1
                  : Math.max(0, Math.min(visible.length - 1, current + (keyboardEvent.key === 'ArrowDown' ? 1 : -1)));
            setSelectedId(visible[next]?.id ?? null);
          }}
        >
          {canLoadOlder && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setRequest({ mode: 'history', sequence: events[0]?.sequence ?? Number.MAX_SAFE_INTEGER })}
              disabled={page.isFetching}
            >
              {uiText('components.load.earlier.events.027648')}
            </Button>
          )}
          <div style={{ height: visible.length * ROW_HEIGHT, position: 'relative' }}>
            {rendered.map((event, index) => {
              const previous = visible[start + index - 1];
              const delta = previous ? Math.max(0, new Date(event.occurredAt).getTime() - new Date(previous.occurredAt).getTime()) : null;
              return (
                <button
                  key={event.id}
                  id={`debug-event-${event.id}`}
                  type="button"
                  role="option"
                  aria-selected={selected?.id === event.id}
                  tabIndex={-1}
                  onClick={() => setSelectedId(event.id)}
                  style={{
                    position: 'absolute',
                    top: (start + index) * ROW_HEIGHT,
                    left: 0,
                    right: 0,
                    height: ROW_HEIGHT,
                    border: 0,
                    borderBottom: '1px solid var(--lk-divider)',
                    background: selected?.id === event.id ? 'var(--lk-bg-3)' : 'transparent',
                    color: 'var(--lk-fg)',
                    textAlign: 'left',
                    padding: '6px 9px',
                    cursor: 'pointer',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
                    <span style={{ ...mono, color: 'var(--lk-fg-4)' }}>#{event.sequence}</span>
                    <span style={{ ...mono, color: 'var(--lk-fg-3)' }}>{formatTime(event.occurredAt)}</span>
                    {delta !== null && <span style={{ ...mono, color: 'var(--lk-fg-4)' }}>+{delta}ms</span>}
                    <span style={{ marginLeft: 'auto', fontSize: 9, color: 'var(--lk-accent)' }}>{categoryFor(event.type)}</span>
                  </div>
                  <div style={{ fontSize: 11.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {cognitiveEventPresentation(event)?.title ?? event.type}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {summaryOf(event)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        <div style={{ minWidth: 0, height: viewportHeight, overflow: 'auto', padding: 12 }}>
          {!selected && (
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>
              {uiText('conversation-debugger.select.an.event.to.inspect.its.request.response.reasoning.69fbf6')}
            </div>
          )}
          {selected && (
            <>
              {compact && (
                <Button variant="ghost" size="sm" onClick={() => setSelectedId(null)}>
                  {uiText('conversation-debugger.back.to.events.444c97')}
                </Button>
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13 }}>{cognitiveEventPresentation(selected)?.title ?? selected.type}</strong>
                <span style={{ ...mono, color: 'var(--lk-fg-3)' }}>#{selected.sequence}</span>
                {selected.status && <span style={{ fontSize: 10, color: 'var(--lk-accent)' }}>{selected.status}</span>}
              </div>
              <CognitiveOperationDetails event={selected} />
              <dl style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '5px 10px', margin: '12px 0', fontSize: 11 }}>
                <dt>{uiText('components.occurred.d3918e')}</dt>
                <dd style={{ margin: 0 }}>{formatTime(selected.occurredAt)}</dd>
                <dt>{uiText('components.persisted.048ac5')}</dt>
                <dd style={{ margin: 0 }}>
                  {selected.ingestedAt ? formatTime(selected.ingestedAt) : uiText('conversation-debugger.unavailable.legacy.907d1c')}
                </dd>
                <dt>Model call</dt>
                <dd style={{ margin: 0, ...mono }}>{selected.modelCallId ?? '—'}</dd>
                <dt>Tool call</dt>
                <dd style={{ margin: 0, ...mono }}>{selected.toolCallId ?? '—'}</dd>
                <dt>Step</dt>
                <dd style={{ margin: 0, ...mono }}>{selected.stepId ?? '—'}</dd>
                <dt>{uiText('components.parent.span.05200b')}</dt>
                <dd style={{ margin: 0, ...mono }}>{selected.parentSpanId ?? '—'}</dd>
              </dl>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: 11 }}>{uiText('components.redacted.raw.json.ea2bdb')}</strong>
                <Button variant="ghost" size="sm" onClick={() => void navigator.clipboard.writeText(JSON.stringify(selected, null, 2))}>
                  {uiText('components.copy.885410')}
                </Button>
              </div>
              {detail.isLoading && (
                <div role="status" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                  {uiText('conversation-debugger.loading.body.and.causality.68c97e')}
                </div>
              )}
              <section aria-label="Request" style={{ marginBottom: 12 }}>
                <strong style={{ fontSize: 11 }}>Request</strong>
                <pre style={{ ...mono, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {JSON.stringify({ payload: selected.payload, modelCall: detail.data?.modelCall }, null, 2)}
                </pre>
              </section>
              {detail.data?.responseBatch && (
                <section aria-label={uiText('components.concrete.response.d291bf')} style={{ marginBottom: 12 }}>
                  <strong style={{ fontSize: 11 }}>Response parts · {detail.data.responseBatch.bodyState}</strong>
                  <div style={{ ...mono, color: 'var(--lk-fg-3)', margin: '5px 0' }}>
                    {uiText('conversation-debugger.indexes.4a343a')} {detail.data.responseBatch.partIndexStart}–{detail.data.responseBatch.partIndexEnd} ·{' '}
                    {detail.data.responseBatch.byteLength} bytes · digest {detail.data.responseBatch.digest.slice(0, 12)}…
                  </div>
                  {detail.data.responseBatch.bodyState !== 'available' ? (
                    <div role="note" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                      Body{' '}
                      {detail.data.responseBatch.bodyState === 'purged'
                        ? uiText('conversation-debugger.removed.by.retention.policy.a089d1')
                        : uiText('console.unavailable.e451e5')}
                      {uiText('conversation-debugger.digest.and.metadata.remain.auditable.f77760')}
                    </div>
                  ) : (
                    <pre
                      style={{
                        margin: 0,
                        maxHeight: 260,
                        overflow: 'auto',
                        padding: 10,
                        borderRadius: 7,
                        background: 'var(--lk-bg-2)',
                        border: '1px solid var(--lk-border)',
                        whiteSpace: 'pre-wrap',
                        overflowWrap: 'anywhere',
                        ...mono,
                      }}
                    >
                      {JSON.stringify(detail.data.responseBatch.body, null, 2)}
                    </pre>
                  )}
                </section>
              )}
              <section aria-label={uiText('components.context.007861')} style={{ marginBottom: 12 }}>
                <strong style={{ fontSize: 11 }}>{uiText('conversation-debugger.context.and.compression.b67e93')}</strong>
                <pre style={{ ...mono, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {JSON.stringify({ checkpoint: detail.data?.checkpoint, snapshot: detail.data?.snapshot }, null, 2)}
                </pre>
              </section>
              <section aria-label={uiText('components.causality.fc5c18')} style={{ marginBottom: 12 }}>
                <strong style={{ fontSize: 11 }}>{uiText('components.causality.fc5c18')}</strong>
                <CognitiveOperationDetails event={selected} />
                <dl style={{ display: 'grid', gridTemplateColumns: '90px 1fr', gap: 4, fontSize: 11 }}>
                  <dt>Span</dt>
                  <dd style={{ margin: 0, ...mono }}>{selected.spanId ?? '—'}</dd>
                  <dt>{uiText('components.parent.span.05200b')}</dt>
                  <dd style={{ margin: 0, ...mono }}>{selected.parentSpanId ?? '—'}</dd>
                  <dt>Model call</dt>
                  <dd style={{ margin: 0, ...mono }}>{selected.modelCallId ?? '—'}</dd>
                  <dt>Tool call</dt>
                  <dd style={{ margin: 0, ...mono }}>{selected.toolCallId ?? '—'}</dd>
                </dl>
              </section>
              <details>
                <summary style={{ fontSize: 11, cursor: 'pointer', marginBottom: 6 }}>
                  {uiText('components.envelope.model.call.checkpoint.and.snapshot.30b542')}
                </summary>
                <pre
                  style={{
                    margin: 0,
                    padding: 10,
                    borderRadius: 7,
                    background: 'var(--lk-bg-2)',
                    border: '1px solid var(--lk-border)',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    ...mono,
                  }}
                >
                  {JSON.stringify(
                    { event: selected, modelCall: detail.data?.modelCall, checkpoint: detail.data?.checkpoint, snapshot: detail.data?.snapshot },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
