import { type CSSProperties, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';

type LogFilter = 'all' | 'running' | 'error' | 'done' | 'chat';

interface TimelineEvent {
  id: string;
  title: string;
  subtitle: string;
  detail: string;
  timestamp: Date;
  status: StatusKind;
  filter: LogFilter;
  source: 'task' | 'step' | 'conversation';
}

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  height: '100%',
  background: 'var(--lk-bg)',
  overflow: 'hidden',
};

const mainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  overflow: 'auto',
  padding: '16px 20px 20px',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const statsGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
  gap: 10,
};

const statStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  borderRadius: 8,
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const timelineStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  borderRadius: 8,
  overflow: 'hidden',
  minWidth: 0,
};

const timelineHeaderStyle: CSSProperties = {
  minHeight: 52,
  padding: '9px 14px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
};

const eventRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '24px minmax(0, 1fr) minmax(92px, auto)',
  gap: 10,
  padding: '12px 14px',
  borderBottom: '1px solid var(--lk-border)',
  alignItems: 'start',
  minWidth: 0,
};

const sidebarStyle: CSSProperties = {
  padding: 12,
  overflowY: 'auto',
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const filterButtonStyle: CSSProperties = {
  width: '100%',
  justifyContent: 'flex-start',
  minHeight: 44,
};

const actionButtonStyle: CSSProperties = {
  minHeight: 44,
};

const searchInputStyle: CSSProperties = {
  ...inputStyle,
  height: 44,
  minHeight: 44,
};

const logsResponsiveCss = `
  @media (max-width: 760px) {
    .lk-logs-main {
      min-width: 0;
    }

    .lk-logs-body {
      padding: 12px !important;
      gap: 12px !important;
    }

    .lk-logs-search {
      width: min(100%, 100vw - 92px) !important;
      min-width: 0 !important;
    }

    .lk-logs-timeline-header {
      align-items: stretch !important;
      flex-direction: column !important;
    }

    .lk-logs-event-row {
      grid-template-columns: 24px minmax(0, 1fr) !important;
    }

    .lk-logs-event-time {
      grid-column: 2;
      white-space: normal !important;
    }
  }
`;

const filterOptions: Array<{ id: LogFilter; label: string; icon: 'List' | 'Play' | 'Flag' | 'Check' | 'Chat' }> = [
  { id: 'all', label: uiText('components.all.b3bafc'), icon: 'List' },
  { id: 'running', label: uiText('chat.running.5e1461'), icon: 'Play' },
  { id: 'error', label: uiText('components.errors.009530'), icon: 'Flag' },
  { id: 'done', label: uiText('console.completed.dbeb4d'), icon: 'Check' },
  { id: 'chat', label: uiText('components.conversations.86d0e6'), icon: 'Chat' },
];

export function LogsPage() {
  const [filter, setFilter] = useState<LogFilter>('all');
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery({ take: 80 }, { staleTime: 15_000, retry: false });
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({}, { staleTime: 30_000, retry: false });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000, retry: false });

  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
  const conversations = useMemo(() => conversationsQuery.data ?? [], [conversationsQuery.data]);
  const agentNames = useMemo(() => new Map<string, string>((agentsQuery.data ?? []).map((agent) => [agent.id, agent.name])), [agentsQuery.data]);

  const timeline = useMemo<TimelineEvent[]>(() => {
    const taskEvents = tasks.flatMap((task): TimelineEvent[] => {
      const taskStatus = mapTaskStatus(task.status);
      const taskAgentName = task.agentId ? agentNames.get(task.agentId) : null;
      const events: TimelineEvent[] = [
        {
          id: `task:${task.id}`,
          title: taskAgentName ? `${taskAgentName}: ${formatTaskTitle(task.input, task.type)}` : formatTaskTitle(task.input, task.type),
          subtitle: `${task.type}${taskAgentName ? ` · ${taskAgentName}` : ''} · ${shortId(task.id)}`,
          detail:
            task.output || task.stepExecutions?.at(-1)?.output || task.stepExecutions?.at(-1)?.input || uiText('logs.no.payload.recorded.for.this.task.888dbf'),
          timestamp: toDate(task.updatedAt ?? task.createdAt),
          status: taskStatus,
          filter: filterForStatus(taskStatus),
          source: 'task',
        },
      ];
      for (const [index, step] of (task.stepExecutions ?? []).entries()) {
        const stepStatus = mapStepStatus(step.status);
        const stepAgentName = step.agentName ?? (step.agentId ? agentNames.get(step.agentId) : null) ?? uiText('chat.no.agent.8262a9');
        events.push({
          id: `step:${task.id}:${step.stepId}:${step.attempt ?? index}`,
          title: step.stepName || uiText('logs.unnamed.step.24a9bf'),
          subtitle: `${stepAgentName} · ${shortId(task.id)}`,
          detail: step.output || step.input || uiText('logs.no.payload.recorded.for.this.step.34576e'),
          timestamp: toDate(step.completedAt ?? step.startedAt ?? task.updatedAt ?? task.createdAt),
          status: stepStatus,
          filter: filterForStatus(stepStatus),
          source: 'step',
        });
      }
      return events;
    });

    const conversationEvents = conversations.map(
      (conversation): TimelineEvent => ({
        id: `conversation:${conversation.id}`,
        title: conversation.title,
        subtitle: `${conversation.surface} · ${conversation.kind}`,
        detail: conversation.targetName || conversation.projectId || uiText('logs.conversation.has.no.associated.target.63040f'),
        timestamp: toDate(conversation.updatedAt ?? conversation.createdAt),
        status: 'queued',
        filter: 'chat',
        source: 'conversation',
      }),
    );

    return [...taskEvents, ...conversationEvents].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }, [agentNames, conversations, tasks]);

  const visibleTimeline = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return timeline.filter((event) => {
      if (filter !== 'all' && event.filter !== filter) return false;
      if (!normalizedQuery) return true;
      return `${event.title} ${event.subtitle} ${event.detail}`.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, query, timeline]);

  const stats = useMemo(
    () => ({
      tasks: tasks.length,
      running: tasks.filter((task) => task.status === 'running' || task.status === 'pending').length,
      errors: tasks.filter((task) => task.status === 'failed').length,
      conversations: conversations.length,
    }),
    [conversations.length, tasks],
  );

  const isLoading = tasksQuery.isLoading || conversationsQuery.isLoading || agentsQuery.isLoading;
  const hasBlockingError = tasksQuery.isError && conversationsQuery.isError;
  const hasPartialError = (tasksQuery.isError || conversationsQuery.isError) && !hasBlockingError;
  const recovery = buildLogsRecovery(tasksQuery.error, conversationsQuery.error);
  const refetchAll = () => {
    void tasksQuery.refetch();
    void conversationsQuery.refetch();
  };

  return (
    <div style={rootStyle}>
      <style>{logsResponsiveCss}</style>
      <WorkspaceSidebar title="Logs" icon="File" ariaLabel={uiText('logs.logs.navigation.c634bc')}>
        <aside style={sidebarStyle} aria-label={uiText('components.log.filters.f77247')}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {filterOptions.map((option) => {
              const active = filter === option.id;
              return (
                <Button
                  key={option.id}
                  variant={active ? 'accent' : 'ghost'}
                  size="sm"
                  leftIcon={<Icon name={option.icon} size="sm" />}
                  onClick={() => setFilter(option.id)}
                  style={filterButtonStyle}
                  aria-pressed={active}
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        </aside>
      </WorkspaceSidebar>

      <main className="lk-logs-main" style={mainStyle} aria-label={uiText('components.operational.logs.b1cde8')}>
        <h1 className="lk-sr-only">{uiText('components.operational.logs.b1cde8')}</h1>
        <TopBar
          icon="File"
          title={uiText('components.operational.activity.7126ac')}
          subtitle={uiText('logs.recent.tasks.agency.steps.and.conversations.f6b048')}
          ariaLabel={uiText('logs.operational.logs.header.6f7f04')}
          right={
            <div className="lk-logs-search" style={{ position: 'relative', minWidth: 220, width: 'min(360px, 34vw)' }}>
              <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={uiText('logs.search.tasks.agents.or.conversations.cf8426')}
                aria-label={uiText('logs.search.logs.4afcbb')}
                style={{ ...searchInputStyle, paddingLeft: 28 }}
              />
            </div>
          }
        />

        <div className="lk-logs-body" style={bodyStyle}>
          <div style={statsGridStyle}>
            <LogStat label="Tasks" value={stats.tasks} />
            <LogStat label={uiText('components.active.5aa11a')} value={stats.running} />
            <LogStat label={uiText('components.errors.009530')} value={stats.errors} tone={stats.errors > 0 ? 'error' : undefined} />
            <LogStat label={uiText('components.conversations.86d0e6')} value={stats.conversations} />
          </div>

          <section style={timelineStyle} aria-label={uiText('components.event.timeline.47ba3e')}>
            <div className="lk-logs-timeline-header" style={timelineHeaderStyle}>
              <h2 style={{ margin: 0, color: 'var(--lk-fg)', fontSize: 13, fontWeight: 650 }}>{uiText('components.recent.activity.0b7b17')}</h2>
              <Button
                variant="ghost"
                size="sm"
                style={actionButtonStyle}
                leftIcon={<Icon name="Refresh" size="sm" />}
                disabled={isLoading}
                onClick={refetchAll}
              >
                {uiText('console.refresh.7ed81f')}
              </Button>
            </div>

            {hasPartialError && (
              <RecoveryBanner
                title={uiText('logs.some.activity.could.not.be.loaded.f5c1f0')}
                description={recovery.partial}
                onRetry={refetchAll}
                onOpenConfig={() => navigate('/console/intelligence/catalog')}
                onShowErrors={() => setFilter('error')}
              />
            )}
            {isLoading && (
              <EmptyState
                icon="Refresh"
                title={uiText('logs.loading.activity.a92833')}
                description={uiText('components.fetching.recent.tasks.steps.and.conversations.6c83ba')}
                role="status"
              />
            )}
            {hasBlockingError && !isLoading && (
              <EmptyState icon="Flag" title={uiText('logs.could.not.load.activity.ad9b03')} description={recovery.blocking} tone="error" role="alert">
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
                  <Button variant="default" size="sm" style={actionButtonStyle} leftIcon={<Icon name="Refresh" size="sm" />} onClick={refetchAll}>
                    {uiText('components.try.again.04fc24')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    style={actionButtonStyle}
                    leftIcon={<Icon name="Settings" size="sm" />}
                    onClick={() => navigate('/console/intelligence/catalog')}
                  >
                    {uiText('components.open.settings.a6fc79')}
                  </Button>
                </div>
              </EmptyState>
            )}
            {!isLoading && !hasBlockingError && visibleTimeline.length === 0 && (
              <EmptyState
                icon={timeline.length === 0 ? 'File' : 'Search'}
                title={timeline.length === 0 ? uiText('logs.no.recorded.activity.8d4b3f') : uiText('logs.no.events.match.the.filters.58a9f6')}
                description={
                  timeline.length === 0
                    ? uiText('logs.execute.a.task.run.an.agency.or.continue.a.ec888c')
                    : uiText('logs.adjust.your.search.or.return.to.all.recent.events.a47e16')
                }
              >
                {timeline.length === 0 ? (
                  <Button variant="default" size="sm" style={actionButtonStyle} leftIcon={<Icon name="Refresh" size="sm" />} onClick={refetchAll}>
                    {uiText('logs.refresh.timeline.1a9a52')}
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    style={actionButtonStyle}
                    leftIcon={<Icon name="List" size="sm" />}
                    onClick={() => {
                      setFilter('all');
                      setQuery('');
                    }}
                  >
                    {uiText('logs.view.all.events.a38007')}
                  </Button>
                )}
              </EmptyState>
            )}
            {!isLoading &&
              !hasBlockingError &&
              visibleTimeline.map((event, index) => (
                <TimelineRow
                  key={event.id}
                  event={event}
                  last={index === visibleTimeline.length - 1}
                  onOpenConfig={() => navigate('/console/intelligence/catalog')}
                  onShowErrors={() => setFilter('error')}
                />
              ))}
          </section>
        </div>
      </main>
    </div>
  );
}

function RecoveryBanner({
  title,
  description,
  onRetry,
  onOpenConfig,
  onShowErrors,
}: {
  title: string;
  description: string;
  onRetry: () => void;
  onOpenConfig: () => void;
  onShowErrors: () => void;
}) {
  return (
    <InlineStatus tone="error" icon="Flag" title={title} role="status" style={{ margin: '10px 14px', color: 'var(--lk-fg-2)' }}>
      <span style={{ color: 'var(--lk-fg-2)' }}>{description}</span>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 6 }}>
        <Button variant="default" size="sm" style={actionButtonStyle} leftIcon={<Icon name="Refresh" size="sm" />} onClick={onRetry}>
          {uiText('components.try.again.04fc24')}
        </Button>
        <Button variant="ghost" size="sm" style={actionButtonStyle} leftIcon={<Icon name="Flag" size="sm" />} onClick={onShowErrors}>
          {uiText('components.view.errors.2e62eb')}
        </Button>
        <Button variant="ghost" size="sm" style={actionButtonStyle} leftIcon={<Icon name="Settings" size="sm" />} onClick={onOpenConfig}>
          {uiText('components.open.settings.a6fc79')}
        </Button>
      </span>
    </InlineStatus>
  );
}

function TimelineRow({ event, last, onOpenConfig, onShowErrors }: { event: TimelineEvent; last: boolean; onOpenConfig: () => void; onShowErrors: () => void }) {
  const recovery = event.status === 'error' ? describeTimelineFailure(event) : null;
  return (
    <div className="lk-logs-event-row" style={{ ...eventRowStyle, borderBottom: last ? 0 : eventRowStyle.borderBottom }}>
      <div style={{ color: iconColor(event.status), paddingTop: 1 }}>
        <Icon name={event.source === 'conversation' ? 'Chat' : event.source === 'step' ? 'Branch' : 'File'} size="sm" />
      </div>
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <div
            style={{ color: 'var(--lk-fg)', fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            title={event.title}
          >
            {event.title}
          </div>
          {event.source === 'conversation' ? <Chip tone="info">chat</Chip> : <StatusChip status={event.status} />}
        </div>
        <div className="lk-mono" style={{ color: 'var(--lk-fg-4)', fontSize: 10.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {event.subtitle}
        </div>
        <div
          style={{
            color: 'var(--lk-fg-3)',
            fontSize: 11.5,
            lineHeight: 1.45,
            maxHeight: recovery ? 52 : 34,
            overflow: 'hidden',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
          }}
          title={event.detail}
        >
          {event.detail}
        </div>
        {recovery && (
          <div
            style={{
              marginTop: 4,
              border: '1px solid color-mix(in oklab, var(--lk-err) 30%, var(--lk-border))',
              background: 'var(--lk-err-soft)',
              borderRadius: 6,
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
              color: 'var(--lk-fg-2)',
              fontSize: 11.5,
              lineHeight: 1.45,
              overflowWrap: 'anywhere',
            }}
          >
            <div style={{ color: 'var(--lk-fg)', fontWeight: 650 }}>{recovery.what}</div>
            <div>{recovery.why}</div>
            <div>{recovery.next}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 2 }}>
              <Button variant="default" size="sm" style={actionButtonStyle} leftIcon={<Icon name="Flag" size="sm" />} onClick={onShowErrors}>
                {uiText('components.view.errors.2e62eb')}
              </Button>
              <Button variant="ghost" size="sm" style={actionButtonStyle} leftIcon={<Icon name="Settings" size="sm" />} onClick={onOpenConfig}>
                {uiText('components.open.settings.a6fc79')}
              </Button>
            </div>
          </div>
        )}
      </div>
      <time
        className="lk-mono lk-logs-event-time"
        dateTime={dateTimeAttribute(event.timestamp)}
        style={{ color: 'var(--lk-fg-4)', fontSize: 10.5, whiteSpace: 'nowrap' }}
      >
        {formatDate(event.timestamp)}
      </time>
    </div>
  );
}

function LogStat({ label, value, tone }: { label: string; value: number; tone?: 'error' }) {
  return (
    <div style={{ ...statStyle, borderColor: tone === 'error' ? 'var(--lk-err)' : 'var(--lk-border)' }}>
      <div style={{ color: 'var(--lk-fg-4)', fontSize: 11, fontWeight: 700 }}>{label}</div>
      <div style={{ color: tone === 'error' ? 'var(--lk-err)' : 'var(--lk-fg)', fontSize: 22, fontWeight: 700, fontFamily: 'var(--lk-ff-mono)' }}>{value}</div>
    </div>
  );
}

function buildLogsRecovery(taskError: unknown, conversationError: unknown): { partial: string; blocking: string } {
  const failedSources = [
    taskError ? `tasks (${extractErrorMessage(taskError)})` : null,
    conversationError ? uiText('logs.conversations.a7e3cf', { value0: extractErrorMessage(conversationError) }) : null,
  ].filter(Boolean);
  const sourceText = failedSources.join('; ') || uiText('components.activity.sources.74962d');
  const why = uiText('logs.likely.cause.the.local.api.is.unavailable.the.trpc.c2a9ef');
  const next = uiText('logs.next.step.try.again.if.the.problem.persists.open.f98be0');
  return {
    partial: uiText('logs.what.happened.did.not.load.885767', { value0: sourceText, value1: why, value2: next }),
    blocking: uiText('logs.what.happened.tasks.and.conversations.did.not.load.34363a', { value0: why, value1: next }),
  };
}

function describeTimelineFailure(event: TimelineEvent): { what: string; why: string; next: string } {
  const detail = event.detail.toLowerCase();
  const why =
    detail.includes('permission') || detail.includes('denied') || detail.includes('unauthorized')
      ? uiText('logs.likely.cause.a.permission.credential.or.tool.policy.blocked.756a38')
      : detail.includes('timeout') || detail.includes('timed out')
        ? uiText('logs.likely.cause.a.provider.local.tool.or.external.service.2b4ab8')
        : detail.includes('model') || detail.includes('provider') || detail.includes('api key')
          ? uiText('logs.likely.cause.incomplete.model.or.provider.configuration.eaf4d3')
          : uiText('logs.likely.cause.a.step.tool.or.agency.configuration.failure.b98f32');
  return {
    what: uiText('logs.what.happened.167f26', {
      value0: event.source === 'step' ? uiText('components.a.step.failed.28f3d8') : uiText('components.the.task.failed.ee6c91'),
    }),
    why,
    next: uiText('logs.next.step.open.the.related.settings.fix.the.resource.820a65'),
  };
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const record = error as { message?: string; data?: { error?: { message?: string } }; shape?: { message?: string } };
    return record.shape?.message ?? record.data?.error?.message ?? record.message ?? uiText('logs.unknown.error.d7cff8');
  }
  return uiText('logs.unknown.error.d7cff8');
}

function mapTaskStatus(status: string): StatusKind {
  if (status === 'completed') return 'done';
  if (status === 'running') return 'running';
  if (status === 'failed') return 'error';
  if (status === 'cancelled') return 'cancelled';
  return 'queued';
}

function mapStepStatus(status: string): StatusKind {
  if (status === 'completed') return 'done';
  if (status === 'running') return 'running';
  if (status === 'failed') return 'error';
  return 'skipped';
}

function filterForStatus(status: StatusKind): LogFilter {
  if (status === 'running' || status === 'queued') return 'running';
  if (status === 'error') return 'error';
  if (status === 'done') return 'done';
  return 'all';
}

function iconColor(status: StatusKind): string {
  if (status === 'running') return 'var(--lk-run)';
  if (status === 'done') return 'var(--lk-ok)';
  if (status === 'error') return 'var(--lk-err)';
  return 'var(--lk-fg-4)';
}

function formatTaskTitle(input: string | null | undefined, type: string): string {
  const clean = input?.trim();
  if (!clean) return `Task ${type}`;
  return clean.length > 90 ? `${clean.slice(0, 87)}...` : clean;
}

function shortId(id: string): string {
  return id.slice(0, 8);
}

function toDate(value: Date | string | undefined | null): Date {
  if (value instanceof Date) return value;
  const date = value ? new Date(value) : new Date(0);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function dateTimeAttribute(date: Date): string | undefined {
  return date.getTime() <= 0 ? undefined : date.toISOString();
}

function formatDate(date: Date): string {
  if (date.getTime() <= 0) return uiText('logs.date.unavailable.81f86d');
  return new Intl.DateTimeFormat(UI_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
