import { trpcClient } from '@/client/lilka/service';
import { TaskExecutionEpochFence } from './task-execution-epoch';

type EventListener = (event: Record<string, unknown>) => void;

type TaskSubscriptionEntry = {
  executionListeners: Set<EventListener>;
  messageListeners: Set<EventListener>;
  executionUnsub: (() => void) | null;
  messageUnsub: (() => void) | null;
  lastExecutionSequence: number;
  lastMessageSequence: number;
  lastMessagePartIndex?: number;
  executionId: string | null;
  epochFence: TaskExecutionEpochFence;
  terminalSeen: boolean;
  executionRetries?: number;
  messageRetries?: number;
  messageProbeTimer?: ReturnType<typeof setTimeout> | null;
  executionRetryTimer: ReturnType<typeof setTimeout> | null;
  messageRetryTimer: ReturnType<typeof setTimeout> | null;
  messageProbeAttempts: number;
};

type AgencySubscriptionEntry = {
  listeners: Set<EventListener>;
  unsubscribe: (() => void) | null;
  lastSequence: number;
  retries: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
};

export function isTaskLiveStatus(status: string | null | undefined): boolean {
  return status === 'running' || status === 'pending';
}

export function isTerminalExecutionEvent(event: Record<string, unknown>): boolean {
  const type = typeof event.type === 'string' ? event.type : null;
  const kind = typeof event.kind === 'string' ? event.kind : null;
  return type === 'done' || (type === 'error' && kind !== 'step.failed') || kind === 'task.failed' || kind === 'task.completed' || kind === 'task.cancelled';
}

export function isMessageFlushEvent(event: Record<string, unknown>): boolean {
  const type = typeof event.type === 'string' ? event.type : null;
  return type === 'stream-terminal';
}

export class TaskLiveSubscriptionManager {
  private readonly entries = new Map<string, TaskSubscriptionEntry>();
  private readonly agencyEntries = new Map<string, AgencySubscriptionEntry>();

  constructor(private readonly client: typeof trpcClient = trpcClient) {}

  subscribeAgencyExecution(agencyId: string, listener: EventListener): () => void {
    const entry = this.ensureAgencyEntry(agencyId);
    entry.listeners.add(listener);
    this.ensureAgencySubscription(agencyId, entry);

    return () => {
      entry.listeners.delete(listener);
      if (entry.listeners.size === 0) this.teardownAgencyEntry(agencyId);
    };
  }

  subscribeExecution(taskId: string, listener: EventListener): () => void {
    const entry = this.ensureEntry(taskId);
    entry.executionListeners.add(listener);
    this.ensureExecutionSubscription(taskId, entry);

    return () => {
      entry.executionListeners.delete(listener);
      this.cleanupIfIdle(taskId);
    };
  }

  subscribeMessage(taskId: string, listener: EventListener): () => void {
    const entry = this.ensureEntry(taskId);
    entry.messageListeners.add(listener);
    this.ensureMessageSubscription(taskId, entry);

    return () => {
      entry.messageListeners.delete(listener);
      this.cleanupIfIdle(taskId);
    };
  }

  markTerminal(taskId: string): void {
    const entry = this.entries.get(taskId);
    if (!entry) return;
    entry.terminalSeen = true;
    // The structural terminal is not a message watermark. Both channels stay
    // open until the journal-backed message stream emits stream-terminal.
  }

  private ensureEntry(taskId: string): TaskSubscriptionEntry {
    const existing = this.entries.get(taskId);
    if (existing) return existing;

    const created: TaskSubscriptionEntry = {
      executionListeners: new Set(),
      messageListeners: new Set(),
      executionUnsub: null,
      messageUnsub: null,
      lastExecutionSequence: 0,
      lastMessageSequence: 0,
      executionId: null,
      epochFence: new TaskExecutionEpochFence(),
      terminalSeen: false,
      messageProbeTimer: null,
      executionRetryTimer: null,
      messageRetryTimer: null,
      messageProbeAttempts: 0,
    };
    this.entries.set(taskId, created);
    return created;
  }

  private ensureAgencyEntry(agencyId: string): AgencySubscriptionEntry {
    const existing = this.agencyEntries.get(agencyId);
    if (existing) return existing;
    const created: AgencySubscriptionEntry = { listeners: new Set(), unsubscribe: null, lastSequence: 0, retries: 0, retryTimer: null };
    this.agencyEntries.set(agencyId, created);
    return created;
  }

  private ensureAgencySubscription(agencyId: string, entry: AgencySubscriptionEntry): void {
    if (entry.unsubscribe) return;
    const subscription = this.client.taskRouter.subscribeAgencyTaskExecutionEvents.subscribe(
      { agencyId, fromSequence: entry.lastSequence },
      {
        onData: (raw) => {
          const event = raw as Record<string, unknown>;
          entry.retries = 0;
          const sequence = typeof event.sequence === 'number' ? event.sequence : null;
          if (sequence !== null) entry.lastSequence = Math.max(entry.lastSequence, sequence);
          for (const listener of entry.listeners) listener(event);
        },
        onError: () => {
          entry.unsubscribe = null;
          const delay = Math.min(1000 * 2 ** entry.retries, 30_000);
          entry.retries += 1;
          if (entry.retryTimer) clearTimeout(entry.retryTimer);
          entry.retryTimer = setTimeout(() => {
            entry.retryTimer = null;
            if (entry.listeners.size > 0) this.ensureAgencySubscription(agencyId, entry);
          }, delay);
        },
      },
    );
    entry.unsubscribe = () => subscription.unsubscribe();
  }

  private ensureExecutionSubscription(taskId: string, entry: TaskSubscriptionEntry): void {
    if (entry.executionUnsub) return;

    const subscription = this.client.taskRouter.subscribeTaskExecutionEvents.subscribe(
      { taskId, fromSequence: entry.lastExecutionSequence },
      {
        onData: (raw) => {
          const event = raw as Record<string, unknown>;
          if (!entry.epochFence.accept(event.executionId)) return;
          if (typeof event.executionId === 'string' && event.executionId !== entry.executionId) {
            entry.messageUnsub?.();
            entry.messageUnsub = null;
            entry.executionId = event.executionId;
            entry.lastMessageSequence = 0;
            entry.lastMessagePartIndex = undefined;
          }
          entry.executionRetries = 0;
          const status = typeof event.status === 'string' ? event.status : null;
          if (status === 'running' || status === 'pending' || event.type === 'step-start') {
            entry.terminalSeen = false;
            entry.messageProbeAttempts = 0;
            if (entry.messageProbeTimer) clearTimeout(entry.messageProbeTimer);
            entry.messageProbeTimer = null;
            this.ensureMessageSubscription(taskId, entry);
          }
          const sequence = typeof event.sequence === 'number' ? event.sequence : null;
          if (sequence !== null) {
            entry.lastExecutionSequence = Math.max(entry.lastExecutionSequence, sequence);
          }

          for (const listener of entry.executionListeners) {
            listener(event);
          }

          if (isTerminalExecutionEvent(event)) {
            this.markTerminal(taskId);
          }
        },
        onError: () => {
          entry.executionUnsub = null;
          // Structural events are process-local. Never carry their cursor
          // across a reconnect because a restarted server begins at 1 again.
          entry.lastExecutionSequence = 0;
          const delay = Math.min(1000 * 2 ** (entry.executionRetries ?? 0), 30_000);
          entry.executionRetries = (entry.executionRetries ?? 0) + 1;
          if (entry.executionRetryTimer) clearTimeout(entry.executionRetryTimer);
          entry.executionRetryTimer = setTimeout(() => {
            entry.executionRetryTimer = null;
            if (entry.executionListeners.size > 0) this.ensureExecutionSubscription(taskId, entry);
          }, delay);
        },
      },
    );

    entry.executionUnsub = () => subscription.unsubscribe();
  }

  private ensureMessageSubscription(taskId: string, entry: TaskSubscriptionEntry): void {
    if (entry.messageUnsub) return;

    const subscription = this.client.messageRouter.subscribeTaskMessageStream.subscribe(
      { taskId, executionId: entry.executionId, fromSequence: entry.lastMessageSequence, fromPartIndex: entry.lastMessagePartIndex },
      {
        onData: (raw) => {
          const event = raw as Record<string, unknown>;
          if (!entry.epochFence.accept(event.executionId)) return;
          entry.messageRetries = 0;
          const eventExecutionId = typeof event.executionId === 'string' ? event.executionId : null;
          if (event.type === 'stream-resync-required') {
            entry.executionId = eventExecutionId;
            entry.lastMessageSequence = 0;
            entry.lastMessagePartIndex = undefined;
            for (const listener of entry.messageListeners) listener(event);
            entry.messageUnsub?.();
            entry.messageUnsub = null;
            this.ensureMessageSubscription(taskId, entry);
            return;
          }
          if (event.type === 'stream-gap') {
            const recoverySequence = typeof event.recoverySequence === 'number' ? event.recoverySequence : 0;
            entry.executionId = eventExecutionId;
            entry.lastMessageSequence = Math.max(0, recoverySequence);
            entry.lastMessagePartIndex = undefined;
            for (const listener of entry.messageListeners) listener(event);
            entry.messageUnsub?.();
            entry.messageUnsub = null;
            this.scheduleMessageProbe(taskId, entry, 250);
            return;
          }
          if (eventExecutionId && entry.executionId !== eventExecutionId) {
            entry.executionId = eventExecutionId;
            entry.lastMessageSequence = 0;
            entry.lastMessagePartIndex = undefined;
            entry.terminalSeen = false;
            entry.messageProbeAttempts = 0;
          }
          const sequence = typeof event.sequence === 'number' ? event.sequence : null;
          const partIndex = typeof event.partIndex === 'number' ? event.partIndex : undefined;
          if (
            sequence !== null &&
            partIndex !== undefined &&
            (sequence < entry.lastMessageSequence ||
              (sequence === entry.lastMessageSequence && entry.lastMessagePartIndex !== undefined && partIndex <= entry.lastMessagePartIndex))
          )
            return;
          // Advance only after every semantic observer applied this event.
          for (const listener of entry.messageListeners) listener(event);
          if (sequence !== null) {
            if (sequence > entry.lastMessageSequence) entry.lastMessagePartIndex = partIndex;
            else if (partIndex !== undefined) entry.lastMessagePartIndex = partIndex;
            entry.lastMessageSequence = Math.max(entry.lastMessageSequence, sequence);
          }
          if (isMessageFlushEvent(event)) {
            entry.messageUnsub?.();
            entry.messageUnsub = null;
            // Probe the durable reader independently of the process-local
            // structural channel so retry/restart can reveal a newer epoch.
            this.scheduleMessageProbe(taskId, entry);
          }
        },
        onError: () => {
          entry.messageUnsub = null;
          const delay = Math.min(1000 * 2 ** (entry.messageRetries ?? 0), 30_000);
          entry.messageRetries = (entry.messageRetries ?? 0) + 1;
          if (entry.messageRetryTimer) clearTimeout(entry.messageRetryTimer);
          entry.messageRetryTimer = setTimeout(() => {
            entry.messageRetryTimer = null;
            if (entry.messageListeners.size > 0) this.ensureMessageSubscription(taskId, entry);
          }, delay);
        },
      },
    );

    entry.messageUnsub = () => subscription.unsubscribe();
  }

  private scheduleMessageProbe(taskId: string, entry: TaskSubscriptionEntry, delayMs?: number): void {
    if (entry.messageProbeTimer || entry.messageListeners.size === 0) return;
    // Structural task events reopen the stream immediately. These durable
    // probes only bridge a missed/restarted structural channel, and therefore
    // must converge instead of polling every completed task forever.
    const maxTerminalProbes = 5;
    if (delayMs === undefined && entry.messageProbeAttempts >= maxTerminalProbes) return;
    const probeDelay = delayMs ?? Math.min(1_000 * 2 ** entry.messageProbeAttempts, 16_000);
    if (delayMs === undefined) entry.messageProbeAttempts += 1;
    entry.messageProbeTimer = setTimeout(() => {
      entry.messageProbeTimer = null;
      if (entry.messageListeners.size > 0) this.ensureMessageSubscription(taskId, entry);
    }, probeDelay);
  }

  private cleanupIfIdle(taskId: string): void {
    const entry = this.entries.get(taskId);
    if (!entry) return;
    if (entry.executionListeners.size === 0 && entry.messageListeners.size === 0) {
      this.teardownEntry(taskId);
    }
  }

  private teardownEntry(taskId: string): void {
    const entry = this.entries.get(taskId);
    if (!entry) return;
    entry.executionUnsub?.();
    entry.messageUnsub?.();
    if (entry.executionRetryTimer) clearTimeout(entry.executionRetryTimer);
    if (entry.messageRetryTimer) clearTimeout(entry.messageRetryTimer);
    if (entry.messageProbeTimer) clearTimeout(entry.messageProbeTimer);
    entry.executionRetryTimer = null;
    entry.messageRetryTimer = null;
    entry.messageProbeTimer = null;
    entry.executionUnsub = null;
    entry.messageUnsub = null;
    if (entry.executionListeners.size === 0 && entry.messageListeners.size === 0) {
      this.entries.delete(taskId);
    }
  }

  private teardownAgencyEntry(agencyId: string): void {
    const entry = this.agencyEntries.get(agencyId);
    if (!entry) return;
    entry.unsubscribe?.();
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    this.agencyEntries.delete(agencyId);
  }
}

export const taskLiveSubscriptionManager = new TaskLiveSubscriptionManager();
