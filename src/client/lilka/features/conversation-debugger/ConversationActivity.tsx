import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { TaskExecutionMessageLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { AgentActivityTimeline, mergeTraceDetails } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export interface ConversationActivityProps {
  projectId: string;
  conversationId: string;
  messages?: TaskExecutionMessageLike[];
  live?: boolean;
  overlay?: boolean;
  onClose?: () => void;
}

export function messagesForExecution(
  messages: TaskExecutionMessageLike[],
  execution: { createdAt: string | Date; completedAt?: string | Date | null; updatedAt: string | Date },
): TaskExecutionMessageLike[] {
  const start = new Date(execution.createdAt).getTime() - 2_000;
  const end = new Date(execution.completedAt ?? execution.updatedAt).getTime() + 2_000;
  return messages.filter((message) => {
    const occurredAt = new Date(message.createdAt ?? 0).getTime();
    return occurredAt >= start && occurredAt <= end;
  });
}

export function activityRunsRefetchInterval(live: boolean, hasRunningExecution: boolean): number | false {
  if (live) return 1_000;
  return hasRunningExecution ? 5_000 : false;
}

export function ConversationActivity({ projectId, conversationId, messages = [], live = false, overlay = false, onClose }: ConversationActivityProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!overlay) return;
    let previousFocus: HTMLElement | null = null;
    const frame = requestAnimationFrame(() => {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      panelRef.current?.querySelector<HTMLButtonElement>(`button[aria-label="${uiText('conversation-debugger.close.activity.1b57ed')}"]`)?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [overlay]);
  const runsQuery = trpc.executionTraceRouter.listExecutionRuns.useQuery(
    { projectId, conversationId, limit: 50 },
    { refetchInterval: (query) => activityRunsRefetchInterval(live, query.state.data?.runs.some((run) => run.status === 'running') === true) },
  );
  const runs = runsQuery.data?.runs ?? [];
  const hasRunningExecution = live || runs.some((run) => run.status === 'running');
  const traceQueries = trpc.useQueries((t) =>
    runs.map((run) =>
      t.executionTraceRouter.queryExecutionTrace({ projectId, traceId: run.id }, { refetchInterval: run.status === 'running' ? 1_000 : false }),
    ),
  );

  const {
    events: mergedEvents,
    snapshots: mergedSnapshots,
    responsePartBatches,
  } = useMemo(
    () =>
      mergeTraceDetails(
        traceQueries.map((query) =>
          query.data
            ? {
                events: query.data.events,
                snapshots: query.data.snapshots,
                responsePartBatches: query.data.responsePartBatches,
              }
            : null,
        ),
      ),
    [traceQueries],
  );

  const isLoading = runsQuery.isLoading || traceQueries.some((query) => query.isLoading);
  const traceError = traceQueries.find((query) => query.isError)?.error;

  return (
    <section
      ref={panelRef}
      style={{ ...rootStyle, ...(overlay ? overlayRootStyle : {}) }}
      aria-label={uiText('conversation-debugger.conversation.activity.a5bdad')}
      onKeyDown={(event) => {
        if (overlay && onClose && event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header style={headerStyle}>
        <Icon name="Activity" size="sm" />
        <strong style={{ fontSize: 13 }}>{uiText('components.activity.c1076f')}</strong>
        {hasRunningExecution && <span style={liveBadgeStyle}>{uiText('components.live.baec5d')}</span>}
        <span style={{ flex: 1 }} />
        {onClose && (
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('conversation-debugger.close.activity.1b57ed')} onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        )}
      </header>
      <div style={bodyStyle}>
        {isLoading && <div style={stateStyle}>{uiText('conversation-debugger.loading.agent.activity.d573b2')}</div>}
        {runsQuery.isError && (
          <div style={errorStyle}>
            {uiText('conversation-debugger.could.not.load.runs.51aafb')} {runsQuery.error.message}
          </div>
        )}
        {traceError && (
          <div style={errorStyle}>
            {uiText('conversation-debugger.could.not.load.activity.706ca2')} {traceError.message}
          </div>
        )}
        {!isLoading && runs.length === 0 && (
          <div style={stateStyle}>
            {live
              ? uiText('conversation-debugger.waiting.for.the.first.execution.events.148ae7')
              : uiText('conversation-debugger.no.detailed.activity.was.recorded.in.this.conversation.151b69')}
          </div>
        )}
        {!isLoading && mergedEvents.length > 0 && (
          <AgentActivityTimeline
            presentationKey={`${projectId}:${conversationId}:activity`}
            events={mergedEvents}
            snapshots={mergedSnapshots}
            responsePartBatches={responsePartBatches}
            messages={messages}
            scopeTitle={uiText('chat.conversation.b70a33')}
            scopeSubtitle={uiText('conversation-debugger.agent.activity.in.this.conversation.e94a63')}
            grouped={false}
          />
        )}
      </div>
    </section>
  );
}

const rootStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  height: '100%',
  overflow: 'hidden',
  border: '1px solid var(--lk-border)',
  borderRadius: 9,
  background: 'var(--lk-bg)',
};
const overlayRootStyle: CSSProperties = { border: 0, borderRadius: 0 };
const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 42,
  padding: '6px 9px 6px 12px',
  borderBottom: '1px solid var(--lk-border)',
  flexShrink: 0,
};
const bodyStyle: CSSProperties = { minHeight: 0, flex: 1, overflow: 'auto', padding: 10 };
const liveBadgeStyle: CSSProperties = {
  fontSize: 10.5,
  fontWeight: 600,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: 'var(--lk-ok)',
};
const stateStyle: CSSProperties = { padding: 16, color: 'var(--lk-fg-2)', fontSize: 13 };
const errorStyle: CSSProperties = { ...stateStyle, color: 'var(--lk-err)' };
