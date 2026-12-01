import { expect, test } from 'bun:test';
import { type ConversationReplayPage, startConversationJournalReplay } from '@/client/lilka/hooks/conversation-journal-replay';

const event = (partIndex: number, text: string) => ({ payload: { type: 'text-delta', text }, cursor: { executionId: 'epoch', sequence: 1, partIndex } });
test('A03 journal replay applies bounded ordered pages through delayed commits and only settles after terminal drain', async () => {
  const inputs: any[] = [],
    seen: string[] = [],
    pending: any[] = [];
  let call = 0,
    terminal = 0;
  const pages: ConversationReplayPage[] = [
    { events: [event(0, 'A')], terminal: false, status: 'running', liveFromEventIndex: 100, pendingPrompts: [{ requestId: 'pending' }] },
    { events: [], terminal: false, status: 'running', liveFromEventIndex: 100 },
    { events: [event(1, 'B')], terminal: false, status: 'completed', liveFromEventIndex: 102 },
    { events: [], terminal: true, status: 'completed', liveFromEventIndex: 102 },
  ];
  const replay = startConversationJournalReplay({
    pollMs: 1,
    isCurrent: () => true,
    fetchPage: async (cursor) => {
      inputs.push(cursor);
      return pages[call++];
    },
    apply: (payload) => seen.push(String(payload.text)),
    pending: (prompts) => pending.push(prompts),
    onPage() {},
    error: (error) => {
      throw error;
    },
    terminal: async () => {
      terminal++;
    },
  });
  await replay.done;
  expect(seen.join('')).toBe('AB');
  expect(inputs[1]).toEqual({ executionId: 'epoch', sequence: 1, partIndex: 0 });
  expect(inputs[3]).toEqual({ executionId: 'epoch', sequence: 1, partIndex: 1 });
  expect(terminal).toBe(1);
  expect(pending[0][0].requestId).toBe('pending');
  replay.stop();
});
test('A03 owner teardown prevents delayed page updates and terminal canonical failure retries without redispatch', async () => {
  let resolve!: (value: ConversationReplayPage) => void,
    applied = 0;
  const stopped = startConversationJournalReplay({
    isCurrent: () => true,
    fetchPage: () =>
      new Promise((done) => {
        resolve = done;
      }),
    apply: () => {
      applied++;
    },
    pending() {},
    onPage() {},
    error() {},
    terminal: async () => {
      applied++;
    },
  });
  stopped.stop();
  resolve({ events: [event(0, 'STALE')], terminal: false, status: 'running', liveFromEventIndex: 0 });
  await stopped.done;
  expect(applied).toBe(0);
  let attempts = 0,
    errors = 0;
  const terminal = startConversationJournalReplay({
    pollMs: 1,
    isCurrent: () => true,
    fetchPage: async () => ({ events: [], terminal: true, status: 'completed', liveFromEventIndex: 1 }),
    apply() {},
    pending() {},
    onPage() {},
    error() {
      errors++;
    },
    terminal: async () => {
      if (++attempts === 1) throw Error('canonical temporarily unavailable');
    },
  });
  await terminal.done;
  expect(attempts).toBe(2);
  expect(errors).toBe(1);
  terminal.stop();
});

test('A03 stop aborts the owned in-flight RPC that otherwise never resolves', async () => {
  let captured: AbortSignal | undefined,
    calls = 0,
    applied = 0;
  const reader = startConversationJournalReplay({
    isCurrent: () => true,
    fetchPage: async (_cursor, signal) => {
      calls++;
      captured = signal;
      return await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    },
    apply: () => {
      applied++;
    },
    pending() {},
    onPage() {},
    error() {},
    terminal: async () => {
      applied++;
    },
  });
  expect(captured?.aborted).toBe(false);
  reader.stop();
  await reader.done;
  expect(captured?.aborted).toBe(true);
  expect(calls).toBe(1);
  expect(applied).toBe(0);
});
