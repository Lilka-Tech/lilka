import { AsyncLocalStorage } from 'node:async_hooks';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

type JournalAppend = (chunk: MessageStreamChunk) => void | Promise<void | MessageStreamChunk> | MessageStreamChunk;

const storage = new AsyncLocalStorage<{ append: JournalAppend }>();

export type WorkBrowserBridgeJournalDetail = {
  projectId: string;
  command: string;
  tabId?: string;
  ok: boolean;
  code?: string;
};

/** Keeps Work Browser bridge commands visible in the conversation execution journal during generation. */
export const workBrowserStreamJournal = {
  /**
   * Wraps stream iteration so tool handlers can journal bridge commands while the model
   * is blocked on `work_browser_*` execution (inside `stream.next()`).
   */
  async *track<T extends AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>>(
    append: JournalAppend,
    stream: T,
  ): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    while (true) {
      const next = await storage.run({ append }, () => stream.next());
      if (next.done) return next.value;
      yield next.value;
    }
  },

  async emitBridgeCommand(detail: WorkBrowserBridgeJournalDetail): Promise<void> {
    const ctx = storage.getStore();
    if (!ctx) return;
    const chunk: MessageStreamChunk = {
      type: 'stream-event',
      eventType: 'work-browser-command',
      ...detail,
    };
    await ctx.append(chunk);
  },
};
