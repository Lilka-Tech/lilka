import { useCallback, useEffect, useMemo, useState } from 'react';
import { appendLiveProgressLine, type LiveProgressLine, toLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { trpc } from '@/client/lilka/service';

export const DISABLED_TASK_PROGRESS_ID = '00000000-0000-0000-0000-000000000000';

export interface LiveTaskProgressMessage {
  stepId?: string | null;
  streamParts?: unknown[];
}

export interface LiveTaskProgressTimeline<Task = unknown> {
  task: Task;
  events?: unknown[];
  messages: LiveTaskProgressMessage[];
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

export function buildLiveTaskProgressLinesFromTimeline(timeline: LiveTaskProgressTimeline | null | undefined): LiveProgressLine[] {
  if (!timeline) return [];
  const eventLines = (timeline.events ?? []).map((event) => toLiveProgressLine(event)).filter((line): line is LiveProgressLine => Boolean(line));
  if (eventLines.length > 0) return eventLines;

  const taskId = typeof (timeline.task as { id?: unknown }).id === 'string' ? (timeline.task as { id: string }).id : undefined;
  return timeline.messages.flatMap((message) =>
    (message.streamParts ?? [])
      .map((part) =>
        toLiveProgressLine({
          ...(part && typeof part === 'object' ? (part as Record<string, unknown>) : {}),
          taskId,
          stepId: message.stepId ?? undefined,
        }),
      )
      .filter((line): line is LiveProgressLine => Boolean(line)),
  );
}

export function reduceLiveTaskProgressEvent(state: LiveTaskProgressState, raw: unknown): LiveTaskProgressState {
  if (!raw || typeof raw !== 'object') return state;
  const event = raw as Record<string, unknown>;
  const type = typeof event.type === 'string' ? event.type : null;
  const line = toLiveProgressLine(event);
  const lines = line ? appendLiveProgressLine(state.lines, line) : state.lines;

  if (type === 'done') {
    return { lines, status: 'completed', errorMessage: null };
  }

  if (type === 'error') {
    const errorMessage = typeof event.error === 'string' ? event.error : 'Agency execution failed';
    return { lines, status: 'error', errorMessage };
  }

  return { lines, status: 'running', errorMessage: null };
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
  const timelineQuery = trpc.taskRouter.queryTaskExecutionTimeline.useQuery(
    { taskId: resolvedTaskId },
    {
      enabled: isEnabled,
    },
  );

  const reset = useCallback(() => {
    setState(EMPTY_STATE);
    setTimelineTask(null);
  }, []);

  useEffect(() => {
    if (!resolvedTaskId) return;
    setState(EMPTY_STATE);
    setTimelineTask(null);
  }, [resolvedTaskId]);

  useEffect(() => {
    const timeline = timelineQuery.data as LiveTaskProgressTimeline<Task> | undefined;
    if (!timeline) return;
    setTimelineTask(timeline.task);
    onTimelineTask?.(timeline.task);
    setState({
      lines: buildLiveTaskProgressLinesFromTimeline(timeline),
      status: 'idle',
      errorMessage: null,
    });
  }, [onTimelineTask, timelineQuery.data]);

  trpc.taskRouter.subscribeTaskExecutionEvents.useSubscription(
    { taskId: resolvedTaskId },
    {
      enabled: isEnabled && subscribe,
      onData: (raw) => {
        const event = raw as unknown as Record<string, unknown>;
        onEvent?.(event);
        const type = typeof event.type === 'string' ? event.type : null;
        setState((current) => reduceLiveTaskProgressEvent(current, event));

        if (type === 'done') {
          onComplete?.(event);
          void timelineQuery.refetch();
          return;
        }

        if (type === 'error') {
          const message = typeof event.error === 'string' ? event.error : 'Agency execution failed';
          onError?.(new Error(message), event);
          void timelineQuery.refetch();
        }
      },
      onError: (err) => {
        const error = new Error(err.message);
        onError?.(error);
        setState((current) => ({ ...current, status: 'error', errorMessage: error.message }));
      },
    },
  );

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
