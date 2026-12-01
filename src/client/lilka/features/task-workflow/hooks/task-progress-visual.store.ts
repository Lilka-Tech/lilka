import { t as uiText } from '@/client/lilka/i18n';
import { createStreamUpdateScheduler } from '@/client/lilka/utils/stream-update-scheduler';
import { TaskExecutionEpochFence } from './task-execution-epoch';
import { isTerminalExecutionEvent, type TaskLiveSubscriptionManager, taskLiveSubscriptionManager } from './task-live-subscription.manager';
import {
  buildLiveTaskProgressLinesFromTimeline,
  deriveStatusFromTask,
  EMPTY_STATE,
  type LiveTaskProgressState,
  type LiveTaskProgressTimeline,
  mergeProgressLines,
  readTaskStatus,
  reduceLiveTaskProgressEvent,
} from './task-progress-state';

type Listener = (state: LiveTaskProgressState) => void;
type Entry = {
  state: LiveTaskProgressState;
  listeners: Set<Listener>;
  scheduler: ReturnType<typeof createStreamUpdateScheduler<LiveTaskProgressState>>;
  unsubscribe: () => void;
  terminal: Pick<LiveTaskProgressState, 'status' | 'errorMessage'> | null;
  executionId: string | null;
  seenIds: Map<string, true>;
};
/** One semantic reduction and one visual flush per task, regardless of observer count. */
export class TaskProgressVisualStore {
  private readonly entries = new Map<string, Entry>();
  constructor(
    private readonly transport: Pick<TaskLiveSubscriptionManager, 'subscribeExecution' | 'subscribeMessage'> = taskLiveSubscriptionManager,
    private readonly scheduleOptions?: Parameters<typeof createStreamUpdateScheduler>[1],
  ) {}
  mergeTimeline(taskId: string, timeline: LiveTaskProgressTimeline): boolean {
    const entry = this.entries.get(taskId);
    if (!entry) return false;
    const status = readTaskStatus(timeline.task);
    if (status === 'completed' || status === 'failed' || status === 'cancelled')
      entry.terminal = { status: status === 'completed' ? 'completed' : 'error', errorMessage: status === 'completed' ? null : entry.state.errorMessage };
    entry.state = {
      lines: mergeProgressLines(buildLiveTaskProgressLinesFromTimeline(timeline), entry.state.lines),
      status: deriveStatusFromTask(status, entry.state.status),
      errorMessage: status === 'completed' ? null : entry.state.errorMessage,
    };
    if (entry.terminal) entry.state = { ...entry.state, ...entry.terminal };
    entry.scheduler.schedule(entry.state);
    return true;
  }
  reset(taskId: string): void {
    const entry = this.entries.get(taskId);
    if (!entry) return;
    entry.scheduler.cancel();
    entry.state = EMPTY_STATE;
    entry.terminal = null;
    entry.seenIds.clear();
    for (const listener of entry.listeners) listener(entry.state);
  }

  subscribe(taskId: string, listener: Listener): () => void {
    let entry = this.entries.get(taskId);
    if (!entry) {
      const listeners = new Set<Listener>();
      const created: Entry = {
        state: EMPTY_STATE,
        listeners,
        terminal: null,
        executionId: null,
        seenIds: new Map(),
        unsubscribe: () => {},
        scheduler: createStreamUpdateScheduler((state) => {
          for (const notify of listeners) notify(state);
        }, this.scheduleOptions),
      };
      entry = created;
      this.entries.set(taskId, created);
      const epochFence = new TaskExecutionEpochFence();
      const receive = (event: Record<string, unknown>) => {
        if (!epochFence.accept(event.executionId)) return;
        const executionId = typeof event.executionId === 'string' ? event.executionId : null;
        if (executionId && created.executionId && executionId !== created.executionId) created.seenIds.clear();
        if (typeof event.id === 'string') {
          if (created.seenIds.has(event.id)) return;
          created.seenIds.set(event.id, true);
          if (created.seenIds.size > 4096) {
            const oldest = created.seenIds.keys().next().value;
            if (oldest !== undefined) created.seenIds.delete(oldest);
          }
        }
        if (
          (executionId && created.executionId && executionId !== created.executionId) ||
          event.type === 'step-start' ||
          (event.type === 'task-updated' && ['running', 'pending'].includes(String(event.status)))
        )
          created.terminal = null;
        if (executionId) created.executionId = executionId;
        if (event.type === 'stream-gap')
          created.state = { ...created.state, errorMessage: uiText('task-workflow.part.of.the.live.history.expired.reconciling.with.the.11d0f5') };
        else created.state = reduceLiveTaskProgressEvent(created.state, event);
        if (isTerminalExecutionEvent(event))
          created.terminal = {
            status: event.type === 'error' || event.kind === 'task.failed' || event.kind === 'task.cancelled' ? 'error' : 'completed',
            errorMessage: typeof event.error === 'string' ? event.error : null,
          };
        if (created.terminal)
          created.state = { ...created.state, status: created.terminal.status, errorMessage: created.terminal.errorMessage ?? created.state.errorMessage };
        if (isTerminalExecutionEvent(event) || event.type === 'stream-terminal') {
          created.scheduler.cancel();
          for (const notify of listeners) notify(created.state);
        } else created.scheduler.schedule(created.state);
      };
      const execution = this.transport.subscribeExecution(taskId, receive);
      const message = this.transport.subscribeMessage(taskId, receive);
      created.unsubscribe = () => {
        execution();
        message();
      };
    }
    entry.listeners.add(listener);
    if (entry.state !== EMPTY_STATE) listener(entry.state);
    const owned = entry;
    return () => {
      owned.listeners.delete(listener);
      if (!owned.listeners.size && this.entries.get(taskId) === owned) {
        owned.scheduler.cancel();
        owned.unsubscribe();
        this.entries.delete(taskId);
      }
    };
  }
}
export const taskProgressVisualStore = new TaskProgressVisualStore();
