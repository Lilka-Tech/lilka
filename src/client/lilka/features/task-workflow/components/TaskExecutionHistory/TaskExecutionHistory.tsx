import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { JournalTranscriptDetails } from '@/client/lilka/features/chat/components/MessagesList/JournalTranscriptDetails';
import { MessageDurableDetails } from '@/client/lilka/features/chat/components/MessagesList/MessageDurableDetails';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { TaskRelationChain } from '@/client/lilka/features/task-workflow/components/TaskRelationChain';
import {
  type CloudTaskCommentPayload,
  type CloudTaskLiveEvent,
  fetchCloudTaskComments,
  isCloudExecutionTask,
} from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { extractSendTaskHandoffs, type SendTaskHandoffItem } from '@/client/lilka/features/task-workflow/utils/taskSendTaskHandoffs';
import { useConversationHistoryWindow } from '@/client/lilka/hooks/useConversationHistoryWindow';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { codingAgentsTrpc, trpc } from '@/client/lilka/service';
import type { UUID } from '@/server/shared/types/uuid';
import { TaskActivityTimeline } from './TaskActivityTimeline';
import { Grid } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

type CommentItem = {
  id: string;
  kind: 'comment';
  stepId?: string | null;
  attempt?: number | null;
  authorType: string;
  authorName?: string | null;
  body: string;
  evidence?: Array<{ kind: string; ref: string; label?: string }> | null;
  createdAt: Date | string;
  executionScope?: {
    agencyId: string | null;
    stepVisitId: string | null;
    invocationPath: Array<{
      agencyId: string;
      agencyName: string;
      wrapperStepId: string;
      wrapperStepName: string;
      wrapperVisitId: string;
      wrapperAttempt: number;
    }>;
  } | null;
};

type TaskActivityItem = CommentItem | SendTaskHandoffItem;

export type StepCommentGroup = {
  key: string;
  items: TaskActivityItem[];
};

type CommentGroup = {
  key: string;
  agencyName: string;
  wrapperStepName: string;
  wrapperAttempt: number;
  items: TaskActivityItem[];
  children: CommentGroup[];
};

export function commentStepGroupKey(item: Pick<TaskActivityItem, 'stepId' | 'attempt' | 'executionScope'>, records: StepExecutionRecord[]): string {
  const stepId = item.stepId ?? 'unknown';
  const attempt = item.attempt ?? 1;
  const visitId = item.executionScope?.stepVisitId ?? '';
  const record =
    records.find(
      (candidate) => candidate.stepId === stepId && (candidate.attempt ?? 1) === attempt && (!visitId || !candidate.visitId || candidate.visitId === visitId),
    ) ?? records.find((candidate) => candidate.stepId === stepId && (candidate.attempt ?? 1) === attempt);

  if (record?.parentStepId) {
    const parent = records.find((candidate) => candidate.stepId === record.parentStepId && (candidate.attempt ?? 1) === attempt);
    if (parent) return `${parent.stepId}:${attempt}:${parent.visitId ?? ''}`;
    return `${record.parentStepId}:${attempt}:`;
  }

  return `${stepId}:${attempt}:${visitId || record?.visitId || ''}`;
}

export function resolveStepGroupLabel(groupKey: string, records: StepExecutionRecord[]): { title: string; subtitle: string } {
  const [stepId, attemptStr] = groupKey.split(':');
  const attempt = Number.parseInt(attemptStr ?? '1', 10) || 1;
  const record = records.find((candidate) => candidate.stepId === stepId && (candidate.attempt ?? 1) === attempt);
  const children = records.filter((candidate) => candidate.parentStepId === stepId && (candidate.attempt ?? 1) === attempt);

  if (children.length > 0) {
    const childNames = children.map((child) => child.stepName?.trim() || child.stepId).join(' + ');
    return {
      title: record?.stepName?.trim() || stepId,
      subtitle: uiText('task-workflow.attempt.5ac7d0', { value0: childNames, value1: attempt }),
    };
  }

  const agentName = record?.agentName?.trim();
  return {
    title: record?.stepName?.trim() || stepId,
    subtitle: agentName
      ? uiText('task-workflow.agent.attempt.60be15', { value0: agentName, value1: attempt })
      : uiText('task-workflow.attempt.6b107f', { value0: attempt }),
  };
}

export function groupItemsByStep(items: TaskActivityItem[], records: StepExecutionRecord[]): StepCommentGroup[] {
  const byStep = new Map<string, TaskActivityItem[]>();
  for (const item of items) {
    const key = commentStepGroupKey(item, records);
    byStep.set(key, [...(byStep.get(key) ?? []), item]);
  }
  return [...byStep.entries()]
    .map(([key, stepItems]) => ({
      key,
      items: [...stepItems].sort((left, right) => itemSortTime(left) - itemSortTime(right)),
    }))
    .sort((left, right) => stepCommentGroupSortTime(left) - stepCommentGroupSortTime(right));
}

export function stepCommentGroupSortTime(group: StepCommentGroup): number {
  return Math.min(...group.items.map(itemSortTime), Number.POSITIVE_INFINITY);
}

export function groupSubagencyComments(
  items: TaskActivityItem[],
  records: StepExecutionRecord[],
): { rootStepGroups: StepCommentGroup[]; groups: CommentGroup[] } {
  const rootItems: TaskActivityItem[] = [];
  const groups: CommentGroup[] = [];
  const insert = (
    siblings: CommentGroup[],
    path: NonNullable<CommentItem['executionScope']>['invocationPath'],
    item: TaskActivityItem,
    depth: number,
  ): void => {
    const scope = path[depth];
    if (!scope) return;
    let group = siblings.find((candidate) => candidate.key === scope.wrapperVisitId);
    if (!group) {
      group = {
        key: scope.wrapperVisitId,
        agencyName: scope.agencyName,
        wrapperStepName: scope.wrapperStepName,
        wrapperAttempt: scope.wrapperAttempt,
        items: [],
        children: [],
      };
      siblings.push(group);
    }
    if (depth === path.length - 1) group.items.push(item);
    else insert(group.children, path, item, depth + 1);
  };
  const ordered = [...items].sort((left, right) => itemSortTime(left) - itemSortTime(right));
  for (const item of ordered) {
    const path = item.executionScope?.invocationPath ?? [];
    if (path.length === 0) rootItems.push(item);
    else insert(groups, path, item, 0);
  }
  return { rootStepGroups: groupItemsByStep(rootItems, records), groups };
}

function itemSortTime(item: TaskActivityItem): number {
  const time = new Date(item.createdAt).getTime();
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

export function commentGroupSortTime(group: CommentGroup): number {
  const itemTimes = group.items.map(itemSortTime);
  const childTimes = group.children.map(commentGroupSortTime);
  return Math.min(...itemTimes, ...childTimes, Number.POSITIVE_INFINITY);
}

export type CommentTimelineEntry =
  | { kind: 'step-group'; sortAt: number; tieKey: string; group: StepCommentGroup }
  | { kind: 'group'; sortAt: number; tieKey: string; group: CommentGroup };

function commentGroupTieKey(group: CommentGroup): string {
  const itemKeys = group.items.map((item) => item.id);
  const childKeys = group.children.map(commentGroupTieKey);
  return [...itemKeys, ...childKeys].sort((left, right) => left.localeCompare(right, UI_LOCALE))[0] ?? group.key;
}

export function buildInterleavedCommentTimeline(grouped: { rootStepGroups: StepCommentGroup[]; groups: CommentGroup[] }): CommentTimelineEntry[] {
  const entries: CommentTimelineEntry[] = [
    ...grouped.rootStepGroups.map((group) => ({
      kind: 'step-group' as const,
      sortAt: stepCommentGroupSortTime(group),
      tieKey: group.key,
      group,
    })),
    ...grouped.groups.map((group) => ({ kind: 'group' as const, sortAt: commentGroupSortTime(group), tieKey: commentGroupTieKey(group), group })),
  ];
  return entries.sort((left, right) => left.sortAt - right.sortAt || left.tieKey.localeCompare(right.tieKey, UI_LOCALE));
}

type SubagencyGroupChildEntry = { kind: 'step-group'; sortAt: number; stepGroup: StepCommentGroup } | { kind: 'group'; sortAt: number; group: CommentGroup };

function buildSubagencyGroupChildren(group: CommentGroup, records: StepExecutionRecord[]): SubagencyGroupChildEntry[] {
  const entries: SubagencyGroupChildEntry[] = [
    ...groupItemsByStep(group.items, records).map((stepGroup) => ({
      kind: 'step-group' as const,
      sortAt: stepCommentGroupSortTime(stepGroup),
      stepGroup,
    })),
    ...group.children.map((child) => ({
      kind: 'group' as const,
      sortAt: commentGroupSortTime(child),
      group: child,
    })),
  ];
  return entries.sort((left, right) => left.sortAt - right.sortAt);
}

export interface TaskExecutionHistoryProps {
  records: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  emptyText?: string;
  originalTaskInput?: string | null;
  task?: TaskLike | null;
  relatedTasks?: TaskLike[];
  agencyName?: string;
  onSelectTask?: (taskId: string) => void;
  historyError?: string | null;
  liveExecution?: ReactNode;
  initialTab?: ActivityTab;
  /** When omitted, resolved from the task project via queryProjectById. */
}

type ActivityTab = 'live' | 'comments' | 'actions';
const tabLabels: Record<ActivityTab, string> = {
  live: uiText('task-workflow.live.execution.821fb0'),
  comments: uiText('console.comments.6fe305'),
  actions: uiText('task-workflow.agent.actions.c2f479'),
};

export function TaskExecutionHistory({
  records,
  messages: providedMessages = [],
  emptyText = uiText('task-workflow.no.steps.recorded.for.this.execution.yet.3c3bce'),
  originalTaskInput,
  task,
  relatedTasks = [],
  agencyName,
  onSelectTask,
  historyError,
  liveExecution,
  initialTab = 'comments',
}: TaskExecutionHistoryProps) {
  const [activityTab, setActivityTab] = useState<ActivityTab>(initialTab);
  const { getAccessToken } = useAuth();
  const isCloudTask = isCloudExecutionTask(task);
  const history = useConversationHistoryWindow(
    task?.id ?? '00000000-0000-0000-0000-000000000000',
    Boolean(task?.id && !isCloudTask && activityTab === 'actions'),
    0,
    'task',
  );
  const messages = isCloudTask ? providedMessages : (history.messages as unknown as TaskExecutionMessageLike[]);
  const [cloudComments, setCloudComments] = useState<CloudTaskCommentPayload[]>([]);
  const [cloudCommentsLoading, setCloudCommentsLoading] = useState(false);
  const [cloudCommentsError, setCloudCommentsError] = useState<string | null>(null);

  const loadCloudComments = useCallback(async () => {
    if (!task?.id || !isCloudTask) return;
    setCloudCommentsLoading(true);
    setCloudCommentsError(null);
    try {
      setCloudComments(await fetchCloudTaskComments(task.id, getAccessToken));
    } catch (error) {
      setCloudCommentsError(error instanceof Error ? error.message : 'Failed to load cloud task comments');
    } finally {
      setCloudCommentsLoading(false);
    }
  }, [getAccessToken, isCloudTask, task?.id]);

  useEffect(() => {
    void loadCloudComments();
  }, [loadCloudComments]);

  codingAgentsTrpc.cloudTasks.subscribeAgencyCloudTasks.useSubscription(
    { agencyId: task?.agencyId ?? '' },
    {
      enabled: isCloudTask && Boolean(task?.agencyId),
      onData: (raw) => {
        const event = raw as unknown as CloudTaskLiveEvent;
        if (event.type === 'task.comment' && event.task.id === task?.id) {
          void loadCloudComments();
        }
      },
    },
  );

  const commentsQuery = trpc.taskRouter.queryTaskComments.useQuery(
    { taskId: task?.id ?? '', limit: 100 },
    {
      enabled: Boolean(task?.id) && !isCloudTask,
      staleTime: 2_000,
      refetchOnMount: 'always',
    },
  );

  const loadedComments = useMemo(() => {
    if (isCloudTask) {
      return cloudComments
        .filter((comment) => comment.authorType === 'agent')
        .map(
          (comment) =>
            ({
              id: comment.id,
              kind: 'comment' as const,
              stepId: comment.stepId,
              authorType: comment.authorType,
              authorName: comment.authorName,
              body: comment.body,
              createdAt: comment.createdAt,
            }) satisfies CommentItem,
        );
    }
    if (!commentsQuery.data) return [] as CommentItem[];
    return commentsQuery.data.comments
      .filter((comment) => comment.authorType === 'agent')
      .map((comment) => ({ ...comment, kind: 'comment' as const })) as CommentItem[];
  }, [cloudComments, commentsQuery.data, isCloudTask]);

  const activityItems = useMemo(() => {
    const handoffs = extractSendTaskHandoffs(messages, records, task);
    return [...loadedComments, ...handoffs].sort((left, right) => itemSortTime(left) - itemSortTime(right));
  }, [loadedComments, messages, records, task]);

  const commentTimeline = useMemo(() => buildInterleavedCommentTimeline(groupSubagencyComments(activityItems, records)), [activityItems, records]);
  const tabs: ActivityTab[] = ['comments', 'live', 'actions'];

  return (
    <div style={historyRootStyle}>
      {task && !isCloudTask && (
        <MessageDurableDetails
          kind="task-row"
          conversationId={task.id as UUID}
          messageId={task.id as UUID}
          originalBytes={task.presentation?.originalBytes ?? 0}
        />
      )}
      {task && (
        <div role="tablist" aria-label={uiText('task-workflow.task.details.f8bc13')} style={tabListStyle}>
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activityTab === tab}
              onClick={() => setActivityTab(tab)}
              style={{ ...tabStyle, ...(activityTab === tab ? activeTabStyle : {}) }}
            >
              {tabLabels[tab]}
            </button>
          ))}
        </div>
      )}

      {activityTab === 'live' && (
        <div style={fullTabStyle}>
          {liveExecution ?? <div style={emptyStateStyle}>{uiText('task-workflow.no.records.available.for.this.execution.b10e11')}</div>}
        </div>
      )}
      {task && activityTab === 'comments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {(task.attachments ?? []).map((attachment) => {
            const filename = attachment.path.split(/[\\/]/).pop() || attachment.path;
            return (
              <div key={`${attachment.path}-${attachment.mimeType ?? ''}`} style={attachmentStyle}>
                <Icon name="Paperclip" size="sm" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--lk-fg-3)', textTransform: 'uppercase' }}>
                    {uiText('components.attachment.707a79')}
                  </div>
                  <Text as="div" size={13} tone="default" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{filename}</Text>
                </div>
              </div>
            );
          })}
          {(isCloudTask ? cloudCommentsLoading : commentsQuery.isLoading) && (
            <div style={mutedTextStyle}>{uiText('task-workflow.loading.comments.43cd1d')}</div>
          )}
          {(isCloudTask ? cloudCommentsError : commentsQuery.error?.message) && (
            <div role="alert" style={errorStyle}>
              {uiText('task-workflow.could.not.load.comments.1774d3')} {isCloudTask ? cloudCommentsError : commentsQuery.error?.message}
            </div>
          )}
          {!isCloudTask && commentsQuery.data?.nextCursor && (
            <div style={mutedTextStyle}>{uiText('task-workflow.showing.the.100.most.recent.comments.earlier.comments.are.c2c41e')}</div>
          )}
          {!(isCloudTask ? cloudCommentsLoading : commentsQuery.isLoading) &&
            !(isCloudTask ? cloudCommentsError : commentsQuery.error) &&
            (task.attachments?.length ?? 0) === 0 &&
            activityItems.length === 0 && <div style={emptyStateStyle}>{uiText('task-workflow.no.comments.or.agent.routing.yet.a1b047')}</div>}
          {commentTimeline.map((entry) =>
            entry.kind === 'step-group' ? (
              <StepCommentGroupPanel key={entry.group.key} group={entry.group} records={records} />
            ) : (
              <SubagencyCommentGroup key={entry.group.key} group={entry.group} records={records} />
            ),
          )}
        </div>
      )}

      {activityTab === 'actions' && (
        <>
          {historyError && (
            <div role="alert" style={errorStyle}>
              {uiText('task-workflow.could.not.load.detailed.activity.448f7f')} {historyError}
            </div>
          )}
          {task && (
            <>
              <nav aria-label={uiText('chat.history.navigation')}>
                <input
                  aria-label={uiText('chat.history.search')}
                  maxLength={200}
                  value={history.navigation.search}
                  onChange={(event) => history.navigation.setSearch(event.target.value)}
                />
                <button type="button" disabled={!history.navigation.older || history.navigation.isLoading} onClick={() => history.navigation.older?.()}>
                  {uiText('chat.history.older')}
                </button>
                <button type="button" disabled={!history.navigation.newer || history.navigation.isLoading} onClick={() => history.navigation.newer?.()}>
                  {uiText('chat.history.newer')}
                </button>
              </nav>
              {history.error && <p role="alert">{history.error.message}</p>}
              <TaskActivityTimeline task={task} records={records} messages={messages} originalTaskInput={originalTaskInput} />
              {history.messages.map((message) => (
                <JournalTranscriptDetails
                  key={`journal:${message.id}`}
                  kind="task"
                  ownerId={task.id as UUID}
                  messageId={message.id}
                  parts={message.streamParts}
                />
              ))}
              {history.messages
                .filter((message) => message.presentation?.detailAvailable)
                .map((message) => (
                  <MessageDurableDetails
                    key={message.id}
                    kind="task"
                    conversationId={task.id as UUID}
                    messageId={message.id}
                    originalBytes={message.presentation!.originalBytes}
                  />
                ))}
            </>
          )}
          {!task && records.length === 0 && <div style={emptyStateStyle}>{emptyText}</div>}
          {task && <TaskRelationChain task={task} relatedTasks={relatedTasks} agencyName={agencyName} onSelectTask={onSelectTask} />}
        </>
      )}
    </div>
  );
}

function formatCommentCreatedAt(value: Date | string): string {
  return new Intl.DateTimeFormat(UI_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value));
}

function ActivityCard({ item, records }: { item: TaskActivityItem; records: StepExecutionRecord[] }) {
  if (item.kind === 'send_task') return <SendTaskCard handoff={item} records={records} />;
  return <CommentCard comment={item} records={records} />;
}

function SendTaskCard({ handoff, records }: { handoff: SendTaskHandoffItem; records: StepExecutionRecord[] }) {
  const execution = records.find(
    (record) =>
      record.stepId === handoff.stepId &&
      (record.attempt ?? 1) === (handoff.attempt ?? 1) &&
      (!handoff.executionScope?.stepVisitId || record.visitId === handoff.executionScope.stepVisitId),
  );
  return (
    <article style={sendTaskStyle}>
      <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
        {execution?.stepName ? `${execution.stepName} · ` : ''}
        {uiText('components.attempt.e7a939')} {handoff.attempt ?? execution?.attempt ?? 1} · send_task · {formatCommentCreatedAt(handoff.createdAt)}
      </div>
      <div style={{ marginTop: 6, fontSize: 13.5, fontWeight: 600, color: 'var(--lk-fg)' }}>
        {handoff.fromAgentName} → {handoff.toAgentName}
      </div>
      <div style={{ marginTop: 6, fontSize: 13.5, lineHeight: 1.55, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {handoff.instruction}
      </div>
    </article>
  );
}

function CommentCard({ comment, records }: { comment: CommentItem; records: StepExecutionRecord[] }) {
  const execution = records.find(
    (record) =>
      record.stepId === comment.stepId &&
      (record.attempt ?? 1) === (comment.attempt ?? 1) &&
      (!comment.executionScope?.stepVisitId || record.visitId === comment.executionScope.stepVisitId),
  );
  return (
    <article style={commentStyle}>
      <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
        {execution?.stepName ? `${execution.stepName} · ` : ''}
        {uiText('components.attempt.e7a939')} {comment.attempt ?? execution?.attempt ?? 1} · {comment.authorName ?? uiText('components.agent.354b2d')} ·{' '}
        {formatCommentCreatedAt(comment.createdAt)}
      </div>
      <div style={{ marginTop: 6, fontSize: 13.5, lineHeight: 1.55, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {comment.body}
      </div>
      {comment.evidence?.length ? (
        <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--lk-fg-2)' }}>
          {uiText('task-workflow.evidence.ee01ae')} {comment.evidence.map((item) => item.label ?? `${item.kind}: ${item.ref}`).join(' · ')}
        </div>
      ) : null}
    </article>
  );
}

function StepCommentGroupPanel({ group, records, nested = false }: { group: StepCommentGroup; records: StepExecutionRecord[]; nested?: boolean }) {
  const { title, subtitle } = resolveStepGroupLabel(group.key, records);
  const body = (
    <Grid gap={6}>
      {group.items.map((item) => (
        <ActivityCard key={item.id} item={item} records={records} />
      ))}
    </Grid>
  );

  if (nested) {
    return (
      <div style={subagencyStepStyle}>
        <div style={stepGroupLabelStyle}>
          {title} · {subtitle}
        </div>
        {body}
      </div>
    );
  }

  return (
    <section style={stepGroupStyle}>
      <Text as="div" size={12} weight={700} tone="default">{title}</Text>
      <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{subtitle}</div>
      <div style={{ marginTop: 10, paddingLeft: 10, borderLeft: '2px solid var(--lk-border-strong)' }}>{body}</div>
    </section>
  );
}

function SubagencyCommentGroup({ group, records }: { group: CommentGroup; records: StepExecutionRecord[] }) {
  const children = buildSubagencyGroupChildren(group, records);
  return (
    <section style={subagencyGroupStyle}>
      <Text as="div" size={12} weight={700} tone="default">
        {uiText('task-workflow.subagency.908f2e')} {group.agencyName}
      </Text>
      <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
        {group.wrapperStepName} {uiText('components.attempt.e156a6')} {group.wrapperAttempt}
      </div>
      <Grid gap={8} style={{ marginTop: 10 }}>
        {children.map((entry) =>
          entry.kind === 'step-group' ? (
            <StepCommentGroupPanel key={entry.stepGroup.key} group={entry.stepGroup} records={records} nested />
          ) : (
            <SubagencyCommentGroup key={entry.group.key} group={entry.group} records={records} />
          ),
        )}
      </Grid>
    </section>
  );
}

const tabListStyle: CSSProperties = {
  display: 'flex',
  gap: 4,
  padding: 4,
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 9,
  background: 'var(--lk-bg-2)',
  width: 'fit-content',
  maxWidth: '100%',
  flexWrap: 'wrap',
};
const tabStyle: CSSProperties = {
  minHeight: 34,
  padding: '0 13px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
};
const attachmentStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  minWidth: 0,
  padding: '9px 11px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
};
const activeTabStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  boxShadow: '0 1px 3px color-mix(in oklab, var(--lk-fg) 12%, transparent)',
};
const historyRootStyle: CSSProperties = { display: 'flex', flex: 1, minHeight: 0, height: '100%', flexDirection: 'column', gap: 14 };
const fullTabStyle: CSSProperties = { display: 'flex', flex: 1, minHeight: 420, overflow: 'hidden' };
const mutedTextStyle: CSSProperties = { color: 'var(--lk-fg-2)', fontSize: 13 };
const emptyStateStyle: CSSProperties = { padding: 16, border: '1px solid var(--lk-border-strong)', borderRadius: 8, color: 'var(--lk-fg-2)', fontSize: 13 };
const commentStyle: CSSProperties = { padding: 12, border: '1px solid var(--lk-border-strong)', borderRadius: 8, background: 'var(--lk-panel)' };
const sendTaskStyle: CSSProperties = {
  padding: 12,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 35%, var(--lk-border-strong))',
  borderRadius: 8,
  background: 'color-mix(in oklab, var(--lk-accent) 5%, var(--lk-panel))',
};
const stepGroupStyle: CSSProperties = {
  padding: 12,
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 9,
  background: 'var(--lk-panel)',
};
const stepGroupLabelStyle: CSSProperties = { fontSize: 11.5, fontWeight: 600, color: 'var(--lk-fg-2)' };
const subagencyGroupStyle: CSSProperties = {
  padding: 12,
  border: '1px solid var(--lk-accent)',
  borderRadius: 9,
  background: 'color-mix(in oklab, var(--lk-accent) 6%, var(--lk-panel))',
};
const subagencyStepStyle: CSSProperties = { display: 'grid', gap: 6, paddingLeft: 10, borderLeft: '2px solid var(--lk-border-strong)' };
const errorStyle: CSSProperties = {
  padding: '10px 12px',
  border: '1px solid var(--lk-err)',
  borderRadius: 7,
  background: 'var(--lk-err-soft)',
  color: 'var(--lk-err)',
  fontSize: 13,
};
