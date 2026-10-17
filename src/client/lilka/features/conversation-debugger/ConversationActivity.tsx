import { type CSSProperties, useMemo, useRef, useState } from 'react';
import { RenameDialog } from '@/client/lilka/features/chat/components/RenameDialog';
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
  const runsQuery = trpc.executionTraceRouter.listExecutionRuns.useQuery(
    { projectId, conversationId, limit: 50 },
    { refetchInterval: (query) => activityRunsRefetchInterval(live, query.state.data?.runs.some((run) => run.status === 'running') === true) },
  );
  const runs = runsQuery.data?.runs ?? [];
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
        {mergedEvents.some((event) => isAuxiliaryTitleFailure(event)) && <AuxiliaryTitleRecovery conversationId={conversationId} />}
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
            showToolbar={false}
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
const bodyStyle: CSSProperties = {
  minHeight: 0,
  flex: 1,
  overflow: 'auto',
  padding: '16px clamp(12px, 3vw, 28px)',
};
const stateStyle: CSSProperties = { padding: 0, color: 'var(--lk-fg-2)', fontSize: 13 };
const errorStyle: CSSProperties = { ...stateStyle, color: 'var(--lk-err)' };

export function isAuxiliaryTitleFailure(event: { type?: string; payload?: unknown }): boolean {
  if (event.type !== 'hook.action.failed' || !event.payload || typeof event.payload !== 'object') return false;
  const metadata = (event.payload as { metadata?: { auxiliaryKind?: string } }).metadata;
  return metadata?.auxiliaryKind === 'conversation-title';
}

export function AuxiliaryTitleRecovery({ conversationId }: { conversationId: string }) {
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const utils = trpc.useUtils();
  const update = trpc.conversationRouter.updateConversation.useMutation({
    onSuccess: () => {
      setEditing(false);
      setSaved(true);
      void utils.conversationRouter.invalidate();
    },
  });
  return (
    <div role="status" style={stateStyle}>
      <p>{uiText(saved ? 'hooks.title.recovered' : 'hooks.title.auxiliaryFailure')}</p>
      <button type="button" onClick={() => setEditing(true)}>
        {uiText('hooks.title.edit')}
      </button>
      <RenameDialog
        isOpen={editing}
        initialValue=""
        isPending={update.isPending}
        errorMessage={update.error?.message}
        onCancel={() => setEditing(false)}
        onConfirm={(title) => update.mutate({ id: conversationId, title })}
      />
    </div>
  );
}
