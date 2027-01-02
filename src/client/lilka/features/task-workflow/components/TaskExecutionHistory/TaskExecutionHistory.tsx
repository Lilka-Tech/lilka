import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { HookExecutionInspection } from '@/client/lilka/features/hooks/inspection/HookExecutionInspection';
import { LineExecutionView } from '@/client/lilka/features/task-workflow/components/LineExecution';
import { TaskRelationChain } from '@/client/lilka/features/task-workflow/components/TaskRelationChain';
import {
  type CloudTaskCommentPayload,
  type CloudTaskLiveEvent,
  fetchCloudTaskComments,
  isCloudExecutionTask,
} from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import type { LineStationDefinition } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';
import type { SendTaskHandoffItem } from '@/client/lilka/features/task-workflow/utils/taskSendTaskHandoffs';
import { useConversationHistoryWindow } from '@/client/lilka/hooks/useConversationHistoryWindow';
import { rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { codingAgentsTrpc, trpc } from '@/client/lilka/service';
import { TaskActivityTimeline } from './TaskActivityTimeline';
import styles from './TaskExecutionHistory.module.css';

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

export interface TaskExecutionHistoryProps {
  records: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  stationDefinitions?: LineStationDefinition[];
  entryStepId?: string | null;
  projectId?: string | null;
  emptyText?: string;
  originalTaskInput?: string | null;
  task?: TaskLike | null;
  relatedTasks?: TaskLike[];
  agencyName?: string;
  onSelectTask?: (taskId: string) => void;
  historyError?: string | null;
  liveExecution?: ReactNode;
  initialTab?: ActivityTab | 'execution' | 'traces';
  /** When omitted, resolved from the task project via queryProjectById. */
}

type ActivityTab = 'live' | 'comments' | 'actions';
type UnifiedMode = 'execution' | 'traces';

function resolveInitialMode(initialTab?: ActivityTab | UnifiedMode): UnifiedMode {
  if (initialTab === 'actions' || initialTab === 'traces') return 'traces';
  return 'execution';
}

export function TaskExecutionHistory({
  records,
  messages: providedMessages = [],
  stationDefinitions = [],
  entryStepId = null,
  projectId = null,
  emptyText = uiText('task-workflow.no.steps.recorded.for.this.execution.yet.3c3bce'),
  originalTaskInput,
  task,
  relatedTasks = [],
  agencyName,
  onSelectTask,
  historyError,
  liveExecution,
  initialTab = 'execution',
}: TaskExecutionHistoryProps) {
  const [mode, setMode] = useState<UnifiedMode>(() => resolveInitialMode(initialTab));
  const { getAccessToken } = useAuth();
  const isCloudTask = isCloudExecutionTask(task);
  const history = useConversationHistoryWindow(task?.id ?? '00000000-0000-0000-0000-000000000000', Boolean(task?.id && !isCloudTask), 0, 'task');
  const messages = isCloudTask
    ? providedMessages
    : (history.messages as unknown as TaskExecutionMessageLike[]).length > 0
      ? (history.messages as unknown as TaskExecutionMessageLike[])
      : providedMessages;
  const [cloudComments, setCloudComments] = useState<CloudTaskCommentPayload[]>([]);
  const [cloudCommentsError, setCloudCommentsError] = useState<string | null>(null);

  const loadCloudComments = useCallback(async () => {
    if (!task?.id || !isCloudTask) return;
    setCloudCommentsError(null);
    try {
      setCloudComments(await fetchCloudTaskComments(task.id, getAccessToken));
    } catch (error) {
      setCloudCommentsError(error instanceof Error ? error.message : 'Failed to load cloud task comments');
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
        .filter((comment) => comment.authorType === 'agent' || comment.authorType === 'user')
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
      .filter((comment) => comment.authorType === 'agent' || comment.authorType === 'user')
      .map((comment) => ({ ...comment, kind: 'comment' as const })) as CommentItem[];
  }, [cloudComments, commentsQuery.data, isCloudTask]);

  const unifiedTabs: Array<{ id: UnifiedMode; label: string }> = [
    { id: 'execution', label: 'Execução' },
    { id: 'traces', label: 'Inspect' },
  ];

  return (
    <div className={styles.root}>
      {task && (
        <div
          role="tablist"
          aria-label={uiText('task-workflow.task.details.f8bc13')}
          className={styles.tabList}
          onKeyDown={(event) => rovingFocusOnKeyDown(event, { horizontal: true })}
        >
          {unifiedTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              onClick={() => setMode(tab.id)}
              className={mode === tab.id ? `${styles.tab} ${styles.tabActive}` : styles.tab}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {mode === 'execution' && (
        <>
          {(isCloudTask ? cloudCommentsError : commentsQuery.error?.message) && (
            <div role="alert" className={styles.error}>
              {uiText('task-workflow.could.not.load.comments.1774d3')} {isCloudTask ? cloudCommentsError : commentsQuery.error?.message}
            </div>
          )}
          {historyError && (
            <div role="alert" className={styles.error}>
              {uiText('task-workflow.could.not.load.detailed.activity.448f7f')} {historyError}
            </div>
          )}
          <LineExecutionView
            task={task}
            records={records}
            messages={messages}
            comments={loadedComments}
            stationDefinitions={stationDefinitions}
            entryStepId={entryStepId}
            originalTaskInput={originalTaskInput}
            liveExecution={liveExecution}
            emptyText={emptyText}
            onInspectTraces={() => setMode('traces')}
          />
          {task && <TaskRelationChain task={task} relatedTasks={relatedTasks} agencyName={agencyName} onSelectTask={onSelectTask} />}
        </>
      )}

      {mode === 'traces' && (
        <div className={styles.inspectStack}>
          {historyError && (
            <div role="alert" className={styles.error}>
              {uiText('task-workflow.could.not.load.detailed.activity.448f7f')} {historyError}
            </div>
          )}
          {task ? (
            <TaskActivityTimeline task={task} records={records} messages={messages} originalTaskInput={originalTaskInput} />
          ) : (
            <div className={styles.emptyState}>{emptyText}</div>
          )}
          {task && projectId && (
            <details className={styles.hookDetails}>
              <summary className={styles.hookSummary}>{uiText('hooks.inspection.title')}</summary>
              <div className={styles.hookBody}>
                <HookExecutionInspection projectId={projectId} taskId={task.id} />
              </div>
            </details>
          )}
          {task && <TaskRelationChain task={task} relatedTasks={relatedTasks} agencyName={agencyName} onSelectTask={onSelectTask} />}
        </div>
      )}
    </div>
  );
}
