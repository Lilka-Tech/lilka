export type ConversationReplayCursor = { executionId: string; sequence: number; partIndex: number };
export type ConversationReplayPage = {
  events: Array<{ payload: Record<string, unknown>; cursor: ConversationReplayCursor }>;
  terminal: boolean;
  status: string;
  gap?: unknown;
  pendingPrompts?: unknown[];
  liveFromEventIndex: number;
  closedInputRequest?: unknown;
  snapshotEventIndex?: number;
};
/** One bounded journal page in flight; no parallel live-payload queue. */
export function startConversationJournalReplay(options: {
  fetchPage: (cursor: ConversationReplayCursor | undefined, signal: AbortSignal) => Promise<ConversationReplayPage>;
  apply: (payload: Record<string, unknown>) => void;
  pending: (prompts: unknown[], page: ConversationReplayPage) => void;
  onPage: (page: ConversationReplayPage) => void;
  terminal: (status: string, signal: AbortSignal) => Promise<void>;
  error: (error: unknown) => void;
  isCurrent: () => boolean;
  pollMs?: number;
}) {
  const abort = new AbortController();
  let stopped = false,
    cursor: ConversationReplayCursor | undefined,
    timer: ReturnType<typeof setTimeout> | undefined,
    wake: (() => void) | undefined;
  const current = () => !stopped && options.isCurrent();
  const wait = () =>
    new Promise<void>((resolve) => {
      wake = resolve;
      timer = setTimeout(() => {
        timer = undefined;
        wake = undefined;
        resolve();
      }, options.pollMs ?? 500);
    });
  const done = (async () => {
    while (current()) {
      let page: ConversationReplayPage;
      try {
        page = await options.fetchPage(cursor, abort.signal);
      } catch (error) {
        if (!current()) return;
        options.error(error);
        await wait();
        continue;
      }
      if (!current()) return;
      if (page.gap) {
        options.error(new Error('CONVERSATION_DURABLE_REPLAY_GAP'));
        return;
      }
      options.onPage(page);
      for (const event of page.events) {
        if (!current()) return;
        if (
          cursor &&
          (event.cursor.executionId !== cursor.executionId ||
            event.cursor.sequence < cursor.sequence ||
            (event.cursor.sequence === cursor.sequence && event.cursor.partIndex <= cursor.partIndex))
        )
          throw new Error('CONVERSATION_REPLAY_CURSOR_REGRESSION');
        options.apply(event.payload);
        cursor = event.cursor;
      }
      // Current snapshots override historical prompt/resolution events in the journal.
      options.pending(page.pendingPrompts ?? [], page);
      if (page.terminal && page.events.length === 0) {
        try {
          await options.terminal(page.status, abort.signal);
          return;
        } catch (error) {
          if (!current()) return;
          options.error(error);
          await wait();
          continue;
        }
      }
      if (!page.events.length) await wait();
    }
  })().catch((error) => {
    if (current()) options.error(error);
  });
  return {
    done,
    stop() {
      stopped = true;
      abort.abort();
      if (timer) clearTimeout(timer);
      timer = undefined;
      wake?.();
      wake = undefined;
    },
  };
}
