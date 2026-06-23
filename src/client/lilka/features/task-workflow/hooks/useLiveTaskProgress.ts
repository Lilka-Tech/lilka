import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appendLiveProgressLine, type LiveProgressLine, toLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import {
  isTaskLiveStatus,
  isTerminalExecutionEvent,
  taskLiveSubscriptionManager,
} from '@/client/lilka/features/task-workflow/hooks/task-live-subscription.manager';
import { trpc } from '@/client/lilka/service';

export const DISABLED_TASK_PROGRESS_ID = '00000000-0000-0000-0000-000000000000';

export interface LiveTaskProgressMessage {
  stepId?: string | null;
  streamParts?: unknown[];
  createdAt?: string | Date;
}

export interface LiveTaskProgressTimeline<Task = unknown> {
  task: Task;
  events?: unknown[];
  messages: LiveTaskProgressMessage[];
  isLive?: boolean;
}

export interface LiveTaskProgressState {
  lines: LiveProgressLine[];
  status: 'idle' | 'running' | 'completed' | 'error';
  errorMessage: string | null;
}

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
  onTimelineTask?: (task: Task) => void;
  onEvent?: (event: Record<string, unknown>) => void;
  onComplete?: (event: Record<string, unknown>) => void;
  onError?: (error: Error, event?: Record<string, unknown>) => void;
}

const EMPTY_STATE: LiveTaskProgressState = {
  lines: [],
  status: 'idle',
  errorMessage: null,
};

function readTaskStatus(task: unknown): string | null {
  if (!task || typeof task !== 'object') return null;
  const status = (task as { status?: unknown }).status;
  return typeof status === 'string' ? status : null;
}

function deriveStatusFromTask(taskStatus: string | null, current: LiveTaskProgressState['status']): LiveTaskProgressState['status'] {
  if (current === 'error') return 'error';
  if (taskStatus === 'running') return 'running';
  if (taskStatus === 'completed') return 'completed';
  if (taskStatus === 'failed' || taskStatus === 'cancelled') return current === 'running' ? 'error' : current;
  if (current === 'running') return 'running';
  return current;
}

export function mergeProgressLines(base: LiveProgressLine[], incoming: LiveProgressLine[]): LiveProgressLine[] {
  return incoming.reduce<LiveProgressLine[]>((lines, line) => appendLiveProgressLine(lines, line), [...base]);
}

export function buildLiveTaskProgressLinesFromTimeline(timeline: LiveTaskProgressTimeline | null | undefined): LiveProgressLine[] {
  if (!timeline) return [];

  const taskId = typeof (timeline.task as { id?: unknown }).id === 'string' ? (timeline.task as { id: string }).id : undefined;
  const items: Array<{ sortKey: number; line: LiveProgressLine }> = [];

  for (const rawEvent of timeline.events ?? []) {
    const event = rawEvent as Record<string, unknown>;
    const line = toLiveProgressLine(event);
    if (!line) continue;
    const createdAt = typeof event.createdAt === 'string' ? Date.parse(event.createdAt) : Number.NaN;
    items.push({ sortKey: Number.isFinite(createdAt) ? createdAt : items.length, line });
  }

  for (const message of timeline.messages) {
    const createdAt =
      message.createdAt instanceof Date ? message.createdAt.getTime() : typeof message.createdAt === 'string' ? Date.parse(message.createdAt) : Number.NaN;
    const sortKey = Number.isFinite(createdAt) ? createdAt : items.length;

    for (const part of message.streamParts ?? []) {
      const line = toLiveProgressLine({
        ...(part && typeof part === 'object' ? (part as Record<string, unknown>) : {}),
        taskId,
        stepId: message.stepId ?? undefined,
      });
      if (line) items.push({ sortKey, line });
    }
  }

  items.sort((left, right) => left.sortKey - right.sortKey);

  return items.reduce<LiveProgressLine[]>((lines, item) => appendLiveProgressLine(lines, item.line), []);
}

export function reduceLiveTaskProgressEvent(state: LiveTaskProgressState, raw: unknown): LiveTaskProgressState {
  if (!raw || typeof raw !== 'object') return state;
  const event = raw as Record<string, unknown>;
  const type = typeof event.type === 'string' ? event.type : null;

  if (type === 'task-updated') {
    const status = typeof event.status === 'string' ? event.status : null;
    return {
      ...state,
      status: deriveStatusFromTask(status, state.status === 'idle' ? 'running' : state.status),
    };
  }

  const line = toLiveProgressLine(event);
  const lines = line ? appendLiveProgressLine(state.lines, line) : state.lines;

  if (type === 'done') {
    return { lines, status: 'completed', errorMessage: null };
  }

  if (type === 'error') {
    const errorMessage = typeof event.error === 'string' ? event.error : 'Agency execution failed';
    return { lines, status: 'error', errorMessage };
  }

  if (type === 'step-start' || type === 'text-delta' || type === 'tool-call' || type === 'tool-result') {
    return { lines, status: 'running', errorMessage: null };
  }

  return { lines, status: state.status === 'idle' ? 'running' : state.status, errorMessage: null };
}

export function useLiveTaskProgress<Task = unknown>({
  taskId,
  enabled = true,
  subscribe = true,
  onTimelineTask,
  onEvent,
  onComplete,
  onError,
}: UseLiveTaskProgressOptions<Task>): LiveTaskProgressResult<Task> {
  const resolvedTaskId = taskId ?? DISABLED_TASK_PROGRESS_ID;
  const isEnabled = enabled && Boolean(taskId);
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
    { taskId: resolvedTaskId },
    {
      enabled: isEnabled,
      refetchInterval: (query) => {
        const taskStatus = readTaskStatus((query.state.data as LiveTaskProgressTimeline | undefined)?.task);
        return taskStatus === 'running' ? 5_000 : false;
      },
    },
  );

  const timeline = timelineQuery.data as LiveTaskProgressTimeline<Task> | undefined;
  const taskStatus = readTaskStatus(timeline?.task ?? timelineTask);
  const shouldSubscribe = isEnabled && subscribe && !liveStopped && isTaskLiveStatus(taskStatus);
  const refetchTimelineRef = useRef(timelineQuery.refetch);
  refetchTimelineRef.current = timelineQuery.refetch;

  const reset = useCallback(() => {
    setState(EMPTY_STATE);
    setTimelineTask(null);
    setLiveStopped(false);
  }, []);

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
    const timelineLines = buildLiveTaskProgressLinesFromTimeline(timeline);
    const nextTaskStatus = readTaskStatus(timeline.task);
    setState((current) => ({
      lines: mergeProgressLines(timelineLines, current.lines),
      status: deriveStatusFromTask(nextTaskStatus, current.status),
      errorMessage: current.status === 'error' ? current.errorMessage : null,
    }));

    if (!isTaskLiveStatus(nextTaskStatus)) {
      setLiveStopped(true);
    }
  }, [timeline]);

  const handleExecutionEvent = useCallback(
    (raw: unknown) => {
      const event = raw as Record<string, unknown>;
      onEventRef.current?.(event);
      const type = typeof event.type === 'string' ? event.type : null;
      setState((current) => reduceLiveTaskProgressEvent(current, event));

      if (type === 'done') {
        onCompleteRef.current?.(event);
        setLiveStopped(true);
        if (taskId) taskLiveSubscriptionManager.markTerminal(taskId);
        void refetchTimelineRef.current();
        return;
      }

      if (type === 'error') {
        const message = typeof event.error === 'string' ? event.error : 'Agency execution failed';
        onErrorRef.current?.(new Error(message), event);
        setLiveStopped(true);
        if (taskId) taskLiveSubscriptionManager.markTerminal(taskId);
        void refetchTimelineRef.current();
        return;
      }

      if (isTerminalExecutionEvent(event)) {
        setLiveStopped(true);
        if (taskId) taskLiveSubscriptionManager.markTerminal(taskId);
        void refetchTimelineRef.current();
      }
    },
    [taskId],
  );

  const handleMessageChunk = useCallback((raw: unknown) => {
    const event = raw as Record<string, unknown>;
    onEventRef.current?.(event);
    setState((current) => reduceLiveTaskProgressEvent(current, event));
  }, []);

  useEffect(() => {
    if (!shouldSubscribe || !taskId) return;

    const unsubscribeExecution = taskLiveSubscriptionManager.subscribeExecution(taskId, handleExecutionEvent);
    const unsubscribeMessage = taskLiveSubscriptionManager.subscribeMessage(taskId, handleMessageChunk);

    return () => {
      unsubscribeExecution();
      unsubscribeMessage();
    };
  }, [handleExecutionEvent, handleMessageChunk, shouldSubscribe, taskId]);

  return useMemo(
    () => ({
      lines: state.lines,
      status: state.status,
      errorMessage: state.errorMessage,
      timelineTask,
      reset,
      refetchTimeline: timelineQuery.refetch,
    }),
    [reset, state.errorMessage, state.lines, state.status, timelineQuery.refetch, timelineTask],
  );
}

export function useAgencyTaskLiveSync(agencyId: string, tasks: Array<{ id: string; status: string }>, enabled = true): void {
  const utils = trpc.useUtils();
  const utilsRef = useRef(utils);
  utilsRef.current = utils;

  const runningTaskIds = useMemo(
    () =>
      tasks
        .filter((task) => task.status === 'running')
        .map((task) => task.id)
        .sort()
        .join(','),
    [tasks],
  );

  const patchTaskStatus = useCallback(
    (taskId: string, status: string) => {
      utilsRef.current.taskRouter.queryTasksByAgency.setData({ agencyId }, (old) => {
        const current = (old ?? []) as Array<{ id: string; status: string }>;
        const index = current.findIndex((item) => item.id === taskId);
        if (index === -1) return old;
        const next = [...current];
        next[index] = { ...next[index], status };
        return next as never;
      });
    },
    [agencyId],
  );

  useEffect(() => {
    if (!enabled || !runningTaskIds) return;

    const unsubscribes = runningTaskIds.split(',').map((taskId) =>
      taskLiveSubscriptionManager.subscribeExecution(taskId, (raw) => {
        const event = raw as Record<string, unknown>;

        if (event.type === 'task-updated' && event.task && typeof event.task === 'object') {
          utilsRef.current.taskRouter.queryTasksByAgency.setData({ agencyId }, (old) => {
            const updated = event.task as { id?: string };
            if (!updated.id) return old;
            const current = ((old ?? []) as Array<{ id: string }>).filter((item) => item.id !== updated.id);
            return [event.task, ...current] as never;
          });
          return;
        }

        if (isTerminalExecutionEvent(event)) {
          const terminalStatus =
            event.type === 'error' || event.kind === 'task.failed' ? 'failed' : event.kind === 'task.cancelled' ? 'cancelled' : 'completed';
          patchTaskStatus(taskId, terminalStatus);
          taskLiveSubscriptionManager.markTerminal(taskId);
          void utilsRef.current.taskRouter.queryTasksByAgency.invalidate({ agencyId });
        }
      }),
    );

    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [agencyId, enabled, patchTaskStatus, runningTaskIds]);
}
