import { retainPresentationQuery } from '@/client/lilka/hooks/presentation-query-residency';
import { useResidentPayloadLease } from '@/client/lilka/hooks/useResidentPayloadLease';
import { t as uiText } from '@/client/lilka/i18n';
import {
  buildLiveTaskProgressLinesFromTimeline,
  deriveStatusFromTask,
  EMPTY_STATE,
  type LiveTaskProgressState,
  type LiveTaskProgressTimeline,
  mergeProgressLines,
  readTaskStatus,
} from './task-progress-state';
import { taskProgressVisualStore } from './task-progress-visual.store';

export {
  buildLiveTaskProgressLinesFromTimeline,
  type LiveTaskProgressMessage,
  type LiveTaskProgressState,
  type LiveTaskProgressTimeline,
  mergeProgressLines,
  reduceLiveTaskProgressEvent,
} from './task-progress-state';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { AGENCY_KANBAN_TASK_LIMIT } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { LiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { applyCloudTaskLiveEvent, type CloudTaskLiveEvent } from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { isTerminalExecutionEvent, taskLiveSubscriptionManager } from '@/client/lilka/features/task-workflow/hooks/task-live-subscription.manager';
import { codingAgentsTrpcClient, trpc } from '@/client/lilka/service';
import { createAgencyCacheWriter, sharedAgencyCacheSubscription } from './agency-cache-subscription';
import { boundTaskCacheRow, boundTaskCacheRows } from './task-cache-presentation';

export const DISABLED_TASK_PROGRESS_ID = '00000000-0000-0000-0000-000000000000';

export interface LiveTaskProgressResult<Task = unknown> {
  lines: LiveProgressLine[];
  status: LiveTaskProgressState['status'];
  errorMessage: string | null;
  timelineTask: Task | null;
  reset: () => void;
  refetchTimeline: () => Promise<unknown>;
}

interface UseLiveTaskProgressOptions<Task> {
  taskId: string | null | undefined;
  enabled?: boolean;
  subscribe?: boolean;
  executionVenue?: 'cloud' | 'local' | null;
  onTimelineTask?: (task: Task) => void;
  onEvent?: (event: Record<string, unknown>) => void;
  onComplete?: (event: Record<string, unknown>) => void;
  onError?: (error: Error, event?: Record<string, unknown>) => void;
}

/** Only persisted workspace metadata can invalidate the corresponding project's catalog. */
export function persistedWorkspaceProjectId(event: Record<string, unknown>): string | null {
  if (event.type !== 'task-updated' || !event.task || typeof event.task !== 'object') return null;
  const task = event.task as Record<string, unknown>;
  return typeof task.projectId === 'string' && typeof task.worktreePath === 'string' && Boolean(task.worktreePersistedAt) ? task.projectId : null;
}

export function useLiveTaskProgress<Task = unknown>({
  taskId,
  enabled = true,
  subscribe = true,
  executionVenue = null,
  onTimelineTask,
  onEvent,
  onComplete,
  onError,
}: UseLiveTaskProgressOptions<Task>): LiveTaskProgressResult<Task> {
  const utils = trpc.useUtils();
  const utilsRef = useRef(utils);
  utilsRef.current = utils;
  const resolvedTaskId = taskId ?? DISABLED_TASK_PROGRESS_ID;
  const isCloudTask = executionVenue === 'cloud';
  const progressAdmitted = useResidentPayloadLease(`task:${resolvedTaskId}`, 1024 * 1024, enabled && Boolean(taskId) && !isCloudTask);
  const isEnabled = enabled && Boolean(taskId) && !isCloudTask && progressAdmitted;
  const [state, setState] = useState<LiveTaskProgressState>(EMPTY_STATE);
  const [timelineTask, setTimelineTask] = useState<Task | null>(null);
  const [liveStopped, setLiveStopped] = useState(false);

  const onTimelineTaskRef = useRef(onTimelineTask);
  const onEventRef = useRef(onEvent);
  const onCompleteRef = useRef(onComplete);
  const onErrorRef = useRef(onError);
  onTimelineTaskRef.current = onTimelineTask;
  onEventRef.current = onEvent;
  onCompleteRef.current = onComplete;
  onErrorRef.current = onError;

  const timelineQuery = trpc.taskRouter.queryTaskExecutionTimeline.useQuery(
    { taskId: resolvedTaskId, presentationOnly: true },
    {
      gcTime: 0,
      enabled: isEnabled,
      refetchInterval: false,
    },
  );

  useEffect(() => {
    if (!isEnabled) return;
    return retainPresentationQuery(`task-progress:${resolvedTaskId}`, () => {
      void utilsRef.current.taskRouter.queryTaskExecutionTimeline.reset({ taskId: resolvedTaskId, presentationOnly: true });
      setState(EMPTY_STATE);
      setTimelineTask(null);
    });
  }, [isEnabled, resolvedTaskId]);
  const timeline = timelineQuery.data as LiveTaskProgressTimeline<Task> | undefined;
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;
  // Subscribe immediately. Waiting for the first timeline snapshot makes short
  // tasks miss their entire live phase; cursor replay reconciles late attaches.
  const shouldSubscribe = isEnabled && subscribe && !liveStopped;
  const refetchTimelineRef = useRef(timelineQuery.refetch);
  refetchTimelineRef.current = timelineQuery.refetch;

  const reset = useCallback(() => {
    if (taskId) taskProgressVisualStore.reset(taskId);
    setState(EMPTY_STATE);
    setTimelineTask(null);
    setLiveStopped(false);
  }, [taskId]);

  useEffect(() => {
    if (!resolvedTaskId) return;
    setState(EMPTY_STATE);
    setTimelineTask(null);
    setLiveStopped(false);
  }, [resolvedTaskId]);

  useEffect(() => {
    if (!timeline) return;
    setTimelineTask(timeline.task);
    onTimelineTaskRef.current?.(timeline.task);
    if (shouldSubscribe && taskId && taskProgressVisualStore.mergeTimeline(taskId, timeline)) return;
    const timelineLines = buildLiveTaskProgressLinesFromTimeline(timeline);
    const nextTaskStatus = readTaskStatus(timeline.task);
    setState((current) => ({
      lines: mergeProgressLines(timelineLines, current.lines),
      status: deriveStatusFromTask(nextTaskStatus, current.status),
      errorMessage: nextTaskStatus === 'completed' ? null : current.errorMessage,
    }));

    // A terminal timeline snapshot is not a transport watermark. Keep the
    // message observer alive until the manager sees the provider flush marker;
    // otherwise a fast final refetch can discard separately delivered chunks.
  }, [timeline, shouldSubscribe, taskId]);

  const handleExecutionEvent = useCallback(
    (raw: unknown) => {
      const event = raw as Record<string, unknown>;
      onEventRef.current?.(event);
      const type = typeof event.type === 'string' ? event.type : null;
      const workspaceProjectId = persistedWorkspaceProjectId(event);
      if (workspaceProjectId) void utilsRef.current.worktreeRouter.listProjectWorktrees.invalidate({ projectId: workspaceProjectId });
      if (type === 'task-updated' && event.task) {
        const liveTask = boundTaskCacheRow(event.task as object) as Task;
        setTimelineTask(liveTask);
        onTimelineTaskRef.current?.(liveTask);
      }
      if (type === 'task.comment.posted' || event.kind === 'task.comment.posted') {
        const commentTaskId = typeof event.taskId === 'string' ? event.taskId : taskId;
        if (commentTaskId) {
          void utilsRef.current?.taskRouter.queryTaskComments.invalidate({ taskId: commentTaskId });
        }
      }

      if (type === 'done') {
        onCompleteRef.current?.(event);
        if (taskId) taskLiveSubscriptionManager.markTerminal(taskId);
        void refetchTimelineRef.current();
        return;
      }

      if (type === 'error' && event.kind !== 'step.failed') {
        const message = typeof event.error === 'string' ? event.error : 'Agency execution failed';
        onErrorRef.current?.(new Error(message), event);
        if (taskId) taskLiveSubscriptionManager.markTerminal(taskId);
        void refetchTimelineRef.current();
        return;
      }

      if (isTerminalExecutionEvent(event)) {
        if (taskId) taskLiveSubscriptionManager.markTerminal(taskId);
        void refetchTimelineRef.current();
      }
    },
    [taskId],
  );

  const handleMessageChunk = useCallback(
    (raw: unknown) => {
      const event = raw as Record<string, unknown>;
      onEventRef.current?.(event);
      if (event.type === 'tool-result' && event.toolName === 'post_task_comment' && taskId) {
        void utilsRef.current.taskRouter.queryTaskComments.invalidate({ taskId });
      }
      if (event.type === 'stream-gap') {
        void refetchTimelineRef.current();
        return;
      }
    },
    [taskId],
  );

  useEffect(() => {
    if (!shouldSubscribe || !taskId) return;

    const unsubscribeVisual = taskProgressVisualStore.subscribe(taskId, setState);
    if (timelineRef.current) taskProgressVisualStore.mergeTimeline(taskId, timelineRef.current);
    const unsubscribeExecution = taskLiveSubscriptionManager.subscribeExecution(taskId, handleExecutionEvent);
    const unsubscribeMessage = taskLiveSubscriptionManager.subscribeMessage(taskId, handleMessageChunk);

    return () => {
      unsubscribeVisual();
      unsubscribeExecution();
      unsubscribeMessage();
    };
  }, [handleExecutionEvent, handleMessageChunk, shouldSubscribe, taskId]);

  return useMemo(
    () => ({
      lines: state.lines,
      status: state.status,
      errorMessage: !progressAdmitted && enabled ? uiText('chat.history.budget.waiting') : state.errorMessage,
      timelineTask,
      reset,
      refetchTimeline: timelineQuery.refetch,
    }),
    [reset, state.errorMessage, state.lines, state.status, timelineQuery.refetch, timelineTask, progressAdmitted, enabled],
  );
}

/**
 * Merges a single agency-execution live event into one task's cached snapshot.
 * A `step-start` event is the only signal that unambiguously advances the
 * task's current step, so `stepId` is only ever updated there — `step-done`
 * leaves it pointing at the step that just finished, matching the DB's own
 * `stepId` semantics (also last-written-step, not "next up").
 */
export function applyAgencyExecutionEventToTask(task: Record<string, unknown>, event: Record<string, unknown>): Record<string, unknown> {
  if (event.type === 'task-updated' && event.task && typeof event.task === 'object') {
    return event.task as Record<string, unknown>;
  }

  const stepId = typeof event.stepId === 'string' ? event.stepId : null;
  const attempt = typeof event.attempt === 'number' ? event.attempt : 1;
  const records = Array.isArray(task.stepExecutions) ? [...(task.stepExecutions as unknown[])] : [];
  let nextStepId: string | null = null;
  if (stepId && event.type === 'step-start') {
    nextStepId = stepId;
    const recordIndex = records.findIndex(
      (record) =>
        record && typeof record === 'object' && (record as { stepId?: unknown }).stepId === stepId && (record as { attempt?: unknown }).attempt === attempt,
    );
    const record = {
      ...(recordIndex >= 0 && records[recordIndex] && typeof records[recordIndex] === 'object' ? (records[recordIndex] as Record<string, unknown>) : {}),
      stepId,
      stepName: typeof event.stepName === 'string' ? event.stepName : uiText('components.step.a15572'),
      agentName: typeof event.agentName === 'string' ? event.agentName : null,
      status: 'running',
      attempt,
      startedAt: event.createdAt,
    };
    if (recordIndex >= 0) records[recordIndex] = record;
    else records.push(record);
  }
  if (stepId && event.type === 'step-done') {
    const recordIndex = records.findIndex(
      (record) =>
        record && typeof record === 'object' && (record as { stepId?: unknown }).stepId === stepId && (record as { attempt?: unknown }).attempt === attempt,
    );
    if (recordIndex >= 0) records[recordIndex] = { ...(records[recordIndex] as Record<string, unknown>), status: 'completed', completedAt: event.createdAt };
  }
  const status = isTerminalExecutionEvent(event)
    ? event.type === 'error' || event.kind === 'task.failed'
      ? 'failed'
      : event.kind === 'task.cancelled'
        ? 'cancelled'
        : 'completed'
    : task.status;
  return { ...task, status, stepExecutions: records, ...(nextStepId ? { stepId: nextStepId } : {}) };
}

function canBootstrapAgencyTaskFromEvent(event: Record<string, unknown>): boolean {
  const type = typeof event.type === 'string' ? event.type : null;
  return type === 'step-start' || type === 'step-done' || type === 'task-updated' || isTerminalExecutionEvent(event);
}

function createAgencyTaskStub(taskId: string, event: Record<string, unknown>): Record<string, unknown> {
  if (event.type === 'task-updated' && event.task && typeof event.task === 'object') {
    return event.task as Record<string, unknown>;
  }

  const statusFromEvent = typeof event.status === 'string' ? event.status : null;
  const status =
    statusFromEvent ??
    (isTerminalExecutionEvent(event)
      ? event.type === 'error' || event.kind === 'task.failed'
        ? 'failed'
        : event.kind === 'task.cancelled'
          ? 'cancelled'
          : 'completed'
      : 'running');

  return {
    id: taskId,
    status,
    input: '',
    createdAt: typeof event.createdAt === 'string' ? event.createdAt : new Date().toISOString(),
    stepExecutions: [],
  };
}

/**
 * Applies one agency execution event to the kanban task list, bootstrapping a
 * minimal task row when live events arrive before the create/refetch cache has
 * the task (or after a stale refetch removed it).
 */
export function mergeAgencyKanbanTasksWithExecutionEvent(
  tasks: Array<Record<string, unknown>>,
  taskId: string,
  event: Record<string, unknown>,
): Array<Record<string, unknown>> {
  const index = tasks.findIndex((task) => task.id === taskId);
  if (index === -1) {
    if (event.type === 'task-updated' && event.task && typeof event.task === 'object') {
      return boundTaskCacheRows([event.task as Record<string, unknown>, ...tasks]);
    }
    if (!canBootstrapAgencyTaskFromEvent(event)) return tasks;
    const stub = createAgencyTaskStub(taskId, event);
    return boundTaskCacheRows([applyAgencyExecutionEventToTask(stub, event), ...tasks]);
  }

  const next = [...tasks];
  next[index] = applyAgencyExecutionEventToTask(tasks[index], event);
  return boundTaskCacheRows(next);
}

export function useAgencyTaskLiveSync(agencyId: string, enabled = true): void {
  const utils = trpc.useUtils();
  const utilsRef = useRef(utils);
  utilsRef.current = utils;

  useEffect(() => {
    if (!enabled) return;

    const writer = createAgencyCacheWriter<Record<string, unknown>>(
      () =>
        (utilsRef.current.taskRouter.queryTasksByAgencyMetadata.getData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }) ?? []) as unknown as Record<
          string,
          unknown
        >[],
      (tasks) => utilsRef.current.taskRouter.queryTasksByAgencyMetadata.setData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }, tasks as never),
      (tasks, raw) => {
        const event = raw as Record<string, unknown>;
        const taskId = typeof event.taskId === 'string' ? event.taskId : null;
        return taskId ? mergeAgencyKanbanTasksWithExecutionEvent(tasks, taskId, event) : tasks;
      },
    );
    const release = sharedAgencyCacheSubscription.subscribe(
      `local:${agencyId}`,
      (receive) => taskLiveSubscriptionManager.subscribeAgencyExecution(agencyId, receive),
      (raw) => {
        const event = raw as Record<string, unknown>;
        writer.receive(event);
        const projectId = persistedWorkspaceProjectId(event);
        if (projectId) void utilsRef.current.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
        if ((event.type === 'task.comment.posted' || event.kind === 'task.comment.posted') && typeof event.taskId === 'string')
          void utilsRef.current.taskRouter.queryTaskComments.invalidate({ taskId: event.taskId });
      },
    );
    return () => {
      release();
      writer.dispose();
    };
  }, [agencyId, enabled]);
}

export function useAgencyCloudTaskLiveSync(agencyId: string, enabled = true): void {
  const utils = trpc.useUtils();
  const utilsRef = useRef(utils);
  utilsRef.current = utils;

  useEffect(() => {
    if (!enabled) return;
    const writer = createAgencyCacheWriter<TaskLike>(
      () => (utilsRef.current.taskRouter.queryTasksByAgencyMetadata.getData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }) ?? []) as unknown as TaskLike[],
      (tasks) => utilsRef.current.taskRouter.queryTasksByAgencyMetadata.setData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }, tasks as never),
      (tasks, raw) => boundTaskCacheRows(applyCloudTaskLiveEvent(tasks, raw as CloudTaskLiveEvent)),
    );
    const release = sharedAgencyCacheSubscription.subscribe(
      `cloud:${agencyId}`,
      (receive) => {
        const subscription = codingAgentsTrpcClient.cloudTasks.subscribeAgencyCloudTasks.subscribe({ agencyId }, { onData: receive });
        return () => subscription.unsubscribe();
      },
      (raw) => {
        const event = raw as CloudTaskLiveEvent;
        writer.receive(event);
        if (event.type === 'task.comment') void utilsRef.current.taskRouter.queryTaskComments.invalidate({ taskId: event.task.id });
      },
    );
    return () => {
      release();
      writer.dispose();
    };
  }, [agencyId, enabled]);
}
