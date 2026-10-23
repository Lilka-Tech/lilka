import { appendLiveProgressLine, type LiveProgressLine, toLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';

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

export const EMPTY_STATE: LiveTaskProgressState = {
  lines: [],
  status: 'idle',
  errorMessage: null,
};

export function readTaskStatus(task: unknown): string | null {
  if (!task || typeof task !== 'object') return null;
  const status = (task as { status?: unknown }).status;
  return typeof status === 'string' ? status : null;
}

export function deriveStatusFromTask(taskStatus: string | null, current: LiveTaskProgressState['status']): LiveTaskProgressState['status'] {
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

  if (type === 'error' && event.kind !== 'step.failed') {
    const errorMessage = typeof event.error === 'string' ? event.error : 'Agency execution failed';
    return { lines, status: 'error', errorMessage };
  }

  if (type === 'step-start' || type === 'text-delta' || type === 'tool-call' || type === 'tool-result') {
    return { lines, status: 'running', errorMessage: null };
  }

  return { lines, status: state.status === 'idle' ? 'running' : state.status, errorMessage: null };
}
