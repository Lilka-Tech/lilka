import { trpcClient } from '@/client/lilka/service';

type EventListener = (event: Record<string, unknown>) => void;

type TaskSubscriptionEntry = {
  executionListeners: Set<EventListener>;
  messageListeners: Set<EventListener>;
  executionUnsub: (() => void) | null;
  messageUnsub: (() => void) | null;
  lastExecutionSequence: number;
  lastMessageSequence: number;
  terminal: boolean;
  executionRetries?: number;
  messageRetries?: number;
};

type AgencySubscriptionEntry = {
  listeners: Set<EventListener>;
  unsubscribe: (() => void) | null;
  lastSequence: number;
  retries: number;
};

export function isTaskLiveStatus(status: string | null | undefined): boolean {
  return status === 'running' || status === 'pending';
}

export function isTerminalExecutionEvent(event: Record<string, unknown>): boolean {
  const type = typeof event.type === 'string' ? event.type : null;
  const kind = typeof event.kind === 'string' ? event.kind : null;
  return type === 'done' || type === 'error' || kind === 'task.failed' || kind === 'task.completed' || kind === 'task.cancelled';
}

class TaskLiveSubscriptionManager {
  private readonly entries = new Map<string, TaskSubscriptionEntry>();
  private readonly agencyEntries = new Map<string, AgencySubscriptionEntry>();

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
    entry.terminal = true;
    this.teardownEntry(taskId);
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
      terminal: false,
    };
    this.entries.set(taskId, created);
    return created;
  }

  private ensureAgencyEntry(agencyId: string): AgencySubscriptionEntry {
    const existing = this.agencyEntries.get(agencyId);
    if (existing) return existing;
    const created: AgencySubscriptionEntry = { listeners: new Set(), unsubscribe: null, lastSequence: 0, retries: 0 };
    this.agencyEntries.set(agencyId, created);
    return created;
  }

  private ensureAgencySubscription(agencyId: string, entry: AgencySubscriptionEntry): void {
    if (entry.unsubscribe) return;
    const subscription = trpcClient.taskRouter.subscribeAgencyTaskExecutionEvents.subscribe(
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
          setTimeout(() => {
            if (entry.listeners.size > 0) this.ensureAgencySubscription(agencyId, entry);
          }, delay);
        },
      },
    );
    entry.unsubscribe = () => subscription.unsubscribe();
  }

  private ensureExecutionSubscription(taskId: string, entry: TaskSubscriptionEntry): void {
    if (entry.executionUnsub || entry.terminal) return;

    const subscription = trpcClient.taskRouter.subscribeTaskExecutionEvents.subscribe(
      { taskId, fromSequence: entry.lastExecutionSequence },
      {
        onData: (raw) => {
          const event = raw as Record<string, unknown>;
          entry.executionRetries = 0;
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
          const delay = Math.min(1000 * 2 ** (entry.executionRetries ?? 0), 30_000);
          entry.executionRetries = (entry.executionRetries ?? 0) + 1;
          setTimeout(() => {
            if (!entry.terminal) this.ensureExecutionSubscription(taskId, entry);
          }, delay);
        },
      },
    );

    entry.executionUnsub = () => subscription.unsubscribe();
  }

  private ensureMessageSubscription(taskId: string, entry: TaskSubscriptionEntry): void {
    if (entry.messageUnsub || entry.terminal) return;

    const subscription = trpcClient.messageRouter.subscribeTaskMessageStream.subscribe(
      { taskId, fromSequence: entry.lastMessageSequence },
      {
        onData: (raw) => {
          const event = raw as Record<string, unknown>;
          entry.messageRetries = 0;
          const sequence = typeof event.sequence === 'number' ? event.sequence : null;
          if (sequence !== null) {
            entry.lastMessageSequence = Math.max(entry.lastMessageSequence, sequence);
          }

          for (const listener of entry.messageListeners) {
            listener(event);
          }
        },
        onError: () => {
          entry.messageUnsub = null;
          const delay = Math.min(1000 * 2 ** (entry.messageRetries ?? 0), 30_000);
          entry.messageRetries = (entry.messageRetries ?? 0) + 1;
          setTimeout(() => {
            if (!entry.terminal) this.ensureMessageSubscription(taskId, entry);
          }, delay);
        },
      },
    );

    entry.messageUnsub = () => subscription.unsubscribe();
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
    this.agencyEntries.delete(agencyId);
  }
}

export const taskLiveSubscriptionManager = new TaskLiveSubscriptionManager();
