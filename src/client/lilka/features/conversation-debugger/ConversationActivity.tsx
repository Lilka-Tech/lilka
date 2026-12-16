import { useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { RenameDialog } from '@/client/lilka/features/chat/components/RenameDialog';
import type { TaskExecutionMessageLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { mergeTraceDetails } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './ConversationActivity.module.css';
import { DshExecutionInspector } from './DshExecutionInspector';

export interface ConversationActivityProps {
  projectId: string;
  conversationId: string;
  messages?: TaskExecutionMessageLike[];
  focusMessageId?: string | null;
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

export function ConversationActivity({
  projectId,
  conversationId,
  messages = [],
  focusMessageId = null,
  live = false,
  overlay = false,
  onClose,
}: ConversationActivityProps) {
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
  const hasInspectableData = mergedEvents.length > 0 || mergedSnapshots.length > 0 || messages.length > 0;

  return (
    <section
      ref={panelRef}
      className={overlay ? `${styles.root} ${styles.overlayRoot}` : styles.root}
      aria-label={uiText('conversation-debugger.conversation.activity.a5bdad')}
      onKeyDown={(event) => {
        if (overlay && onClose && event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {onClose ? (
        <header className={styles.header}>
          <div className={styles.headerTitle}>
            <Icon name="Activity" size="sm" />
            <span>{uiText('dsh.inspector.headerTitle')}</span>
          </div>
          <button type="button" className={styles.closeBtn} aria-label={uiText('common.close')} title={uiText('common.close')} onClick={onClose}>
            <Icon name="X" size="sm" />
          </button>
        </header>
      ) : null}

      <div className={styles.body}>
        {isLoading && <div className={styles.state}>{uiText('conversation-debugger.loading.agent.activity.d573b2')}</div>}
        {runsQuery.isError && (
          <div className={`${styles.state} ${styles.error}`}>
            {uiText('conversation-debugger.could.not.load.runs.51aafb')} {runsQuery.error.message}
          </div>
        )}
        {traceError && (
          <div className={`${styles.state} ${styles.error}`}>
            {uiText('conversation-debugger.could.not.load.activity.706ca2')} {traceError.message}
          </div>
        )}
        {!isLoading && !hasInspectableData && (
          <div className={styles.state}>
            {live
              ? uiText('conversation-debugger.waiting.for.the.first.execution.events.148ae7')
              : uiText('conversation-debugger.no.detailed.activity.was.recorded.in.this.conversation.151b69')}
          </div>
        )}
        {mergedEvents.some((event) => isAuxiliaryTitleFailure(event)) && <AuxiliaryTitleRecovery conversationId={conversationId} />}
        {!isLoading && hasInspectableData && (
          <DshExecutionInspector
            events={mergedEvents}
            snapshots={mergedSnapshots}
            responsePartBatches={responsePartBatches}
            messages={messages}
            focusMessageId={focusMessageId}
          />
        )}
      </div>
    </section>
  );
}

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
    <div role="status" className={styles.state}>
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
