import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { assertCoalescedCapturedPrefix, forcedReplayScenario, SC20_A, SC20_B } from './replay-ui-boundaries.mjs';
import {
  assertRendererReplayProgress,
  installReplayUiTransport,
  observeRendererReplayPages,
  rendererReplayPageRecord,
  unwrapReplayWire,
} from './replay-ui-transport.mjs';

const hash = (x: string) => createHash('sha256').update(x).digest('hex');
test('coalesced durable prefix is bound to captured stream and validates digest/range/text before UI replay', () => {
  const source = { streamKey: 'call', sourceStart: 1, sourceEnd: 3, textStart: 0, textEnd: 26 };
  const parts = [
    { type: 'text', partIndex: 0, payload: { text: 'SC20_TEXT_A' } },
    { type: 'reasoning-delta', partIndex: 1, payload: { text: SC20_A + SC20_B, journalSource: source } },
  ];
  const body = JSON.stringify(parts);
  const snapshot = { batches: [{ id: 'batch', modelCallId: 'call', digest: hash(body), body, partIndexStart: 0, partIndexEnd: 1 }] };
  const captured = { source: { ...source, sourceEnd: 2 }, eventIndex: 1 };
  expect(assertCoalescedCapturedPrefix(snapshot, captured)).toMatchObject({ batchId: 'batch', partIndex: 1 });
  expect(() => assertCoalescedCapturedPrefix(snapshot, { source: { ...captured.source, streamKey: 'foreign' } })).toThrow('NOT_PROVEN');
  expect(() => assertCoalescedCapturedPrefix({ ...snapshot, batches: [{ ...snapshot.batches[0], digest: 'bad' }] }, captured)).toThrow('CORRUPT');
  const missing = JSON.stringify(parts.slice(0, 1));
  expect(() =>
    assertCoalescedCapturedPrefix({ batches: [{ ...snapshot.batches[0], body: missing, digest: hash(missing), partIndexEnd: 0 }] }, captured),
  ).toThrow('NOT_PROVEN');
});
test('proxy forwards real envelopes unchanged, withholds bounded suffix and replays only original retired operation ID', async () => {
  let handler: any, clientListener: any, serverListener: any;
  const delivered: string[] = [],
    upstream: string[] = [],
    closed: any[] = [];
  const server = { onMessage: (fn: any) => (serverListener = fn), send: (x: string) => upstream.push(x), close: (x: any) => closed.push(x) };
  const route = {
    url: () => 'ws://127.0.0.1:12345/trpc',
    connectToServer: () => server,
    onMessage: (fn: any) => (clientListener = fn),
    send: (x: string) => delivered.push(x),
    close: (x: any) => closed.push(x),
  };
  const page = { routeWebSocket: async (_: any, fn: any) => (handler = fn), unrouteWebSocket: async () => {} };
  const gate = await installReplayUiTransport(page);
  handler(route);
  const subscribe = JSON.stringify({
    id: 7,
    method: 'subscription',
    params: { path: 'messageRouter.subscribeConversationGeneration', input: { runId: 'run-A', fromEventIndex: 0 } },
  });
  clientListener(subscribe);
  expect(upstream).toEqual([subscribe]);
  const packet = {
    id: 7,
    result: {
      type: 'data',
      data: { type: 'reasoning-delta', text: SC20_A, eventIndex: 1, journalSource: { streamKey: 'call-A', sourceStart: 1, sourceEnd: 2 } },
    },
  };
  const raw = JSON.stringify(packet);
  serverListener(raw);
  serverListener(JSON.stringify({ id: 7, result: { type: 'data', data: { type: 'reasoning-delta', text: SC20_B, eventIndex: 2 } } }));
  expect(delivered).toEqual([raw]);
  expect(gate.state.blockedFrames).toBe(1);
  gate.disconnect();
  expect(closed).toHaveLength(2);
  handler(route);
  clientListener(
    JSON.stringify({ id: 7, method: 'subscription', params: { path: 'messageRouter.subscribeConversationGeneration', input: { runId: 'run-A' } } }),
  );
  clientListener(JSON.stringify({ id: 7, method: 'subscription.stop' }));
  clientListener(
    JSON.stringify({ id: 8, method: 'subscription', params: { path: 'messageRouter.subscribeConversationGeneration', input: { runId: 'run-B' } } }),
  );
  gate.replayStale();
  expect(JSON.parse(delivered.at(-1)!).id).toBe(7);
  expect(delivered.at(-1)).toBe(raw);
  expect(unwrapReplayWire(JSON.parse(delivered.at(-1)!)).journalSource.streamKey).toBe('call-A');
  expect(() => gate.assert()).toThrow('NOT_PROVEN');
  await gate.close();
});
test('strict provider script has real bounded burst and exactly two independently prompted business turns', () => {
  const scenario = forcedReplayScenario();
  expect(scenario.turns).toHaveLength(2);
  expect(scenario.turns[0].chunks.filter((x) => 'reasoning' in x)).toHaveLength(1402);
  expect(scenario.turns[1].expect.lastUserMessage).toBe('SC20_PROMPT_B');
});

test('actual renderer replay evidence requires exact last-applied cursor continuation and preserves whole-batch semantics', () => {
  const source = { streamKey: 'call', sourceStart: 1, sourceEnd: 3 };
  const first = rendererReplayPageRecord(
    { conversationId: 'conv', runId: 'run' },
    {
      executionId: 'epoch',
      status: 'running',
      events: [
        { cursor: { executionId: 'epoch', sequence: 4, partIndex: 1 }, payload: { type: 'reasoning-delta', text: SC20_A + SC20_B, journalSource: source } },
      ],
    },
  );
  const next = rendererReplayPageRecord(
    { conversationId: 'conv', runId: 'run', executionId: 'epoch', afterSequence: 4, afterPartIndex: 1 },
    { executionId: 'epoch', status: 'running', events: [] },
  );
  const options = { runId: 'run', conversationId: 'conv', captured: { source: { streamKey: 'call', sourceStart: 1, sourceEnd: 2 } } };
  expect(assertRendererReplayProgress([first, next], options)).toMatchObject({
    continuations: 1,
    coalescedCapturedAB: true,
    pageContract: 'whole durable batches; not a partial-page UI contract',
  });
  for (const change of [
    (v: any) => (v[1].input.afterPartIndex = 0),
    (v: any) => (v[1].input.conversationId = 'foreign'),
    (v: any) => (v[1].events = [...v[0].events]),
    (v: any) => (v[0].events[0].startsCapturedAB = false),
  ]) {
    const bad = structuredClone([first, next]);
    change(bad);
    expect(() => assertRendererReplayProgress(bad, options)).toThrow();
  }
});

test('renderer response observer close stops listeners, fails bounded stalled body and ignores late completion', async () => {
  let listener: any,
    removed = false,
    resolveBody: any;
  const body = new Promise<Buffer>((resolve) => (resolveBody = resolve));
  const page = {
    on: (_: string, fn: any) => (listener = fn),
    off: (_: string, fn: any) => {
      expect(fn).toBe(listener);
      removed = true;
    },
  };
  const observer = observeRendererReplayPages(page, { closeTimeoutMs: 10 });
  const response = {
    url: () => 'http://127.0.0.1/trpc/messageRouter.queryConversationGenerationReplayPage',
    body: () => body,
    request: () => ({ failure: () => null }),
  };
  listener(response);
  const started = performance.now();
  await expect(observer.close()).rejects.toThrow('CLOSE_TIMEOUT');
  expect(performance.now() - started).toBeLessThan(500);
  expect(removed).toBe(true);
  expect(observer.state.requests).toBe(1);
  listener(response);
  expect(observer.state.requests).toBe(1);
  resolveBody(Buffer.from('{}'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(observer.state.pages).toEqual([]);
  expect(() => observer.check()).not.toThrow();
});

function replayResponseFixture() {
  let listener: any;
  const page = { on: (_: string, fn: any) => (listener = fn), off: () => {} };
  const response = (index: number, body: () => Promise<Buffer>) => ({
    url: () => 'http://127.0.0.1/trpc/messageRouter.queryConversationGenerationReplayPage',
    body,
    status: () => 200,
    request: () => ({
      url: () =>
        'http://127.0.0.1/trpc/messageRouter.queryConversationGenerationReplayPage?input=' +
        encodeURIComponent(JSON.stringify({ conversationId: 'conv', runId: 'run-' + index })),
      failure: () => null,
    }),
  });
  const bytes = (padding = '') => Buffer.from(JSON.stringify({ result: { data: { executionId: 'epoch', status: 'running', events: [], padding } } }));
  return { page, response, bytes, emit: (value: any) => listener(value) };
}
test('observer bounds four actual outstanding bodies and flushes reversed completions in response order', async () => {
  const f = replayResponseFixture(),
    observer = observeRendererReplayPages(f.page);
  const resolves: Array<(value: Buffer) => void> = [];
  for (let i = 0; i < 4; i++)
    f.emit(
      f.response(
        i,
        () =>
          new Promise((resolve) => {
            resolves[i] = resolve;
          }),
      ),
    );
  expect(observer.state.peakOutstanding).toBe(4);
  for (const i of [3, 2, 1]) {
    resolves[i](f.bytes());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(observer.state.pages).toEqual([]);
  expect(observer.state.outstanding).toBe(4);
  resolves[0](f.bytes());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(observer.state.pages.map((value: any) => value.input.runId)).toEqual(['run-0', 'run-1', 'run-2', 'run-3']);
  expect(observer.state.outstanding).toBe(0);
  observer.check();
  await observer.close();
});
test('fifth stalled response fails with exact concurrency diagnostic without reading its body', async () => {
  const f = replayResponseFixture(),
    observer = observeRendererReplayPages(f.page);
  const resolves: Array<(value: Buffer) => void> = [];
  for (let i = 0; i < 4; i++)
    f.emit(
      f.response(
        i,
        () =>
          new Promise((resolve) => {
            resolves[i] = resolve;
          }),
      ),
    );
  let fifthReads = 0;
  f.emit(
    f.response(4, async () => {
      fifthReads++;
      return f.bytes();
    }),
  );
  expect(() => observer.check()).toThrow('OBSERVER_CAP');
  expect(fifthReads).toBe(0);
  expect(observer.state.capFailure).toMatchObject({ kind: 'outstanding-responses', ordinal: 4, outstanding: 4, requests: 5 });
  resolves.forEach((resolve) => resolve(f.bytes()));
  await expect(observer.close()).rejects.toThrow('OBSERVER_CAP');
});
test('observer enforces aggregate body bytes independently of per-response size and stops further reads', async () => {
  const f = replayResponseFixture(),
    observer = observeRendererReplayPages(f.page);
  const payload = f.bytes('x'.repeat(500000));
  expect(payload.length).toBeLessThan(observer.state.limits.responseBytes);
  for (let i = 0; i < 9; i++) {
    f.emit(f.response(i, async () => payload));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(() => observer.check()).toThrow('RESPONSE_TOTAL_CAP');
  expect(observer.state.capFailure?.kind).toBe('total-response-bytes');
  expect(observer.state.totalResponseBytes).toBe(payload.length * 9);
  expect(observer.state.pages).toHaveLength(8);
  let extraReads = 0;
  f.emit(
    f.response(10, async () => {
      extraReads++;
      return f.bytes();
    }),
  );
  expect(extraReads).toBe(0);
  await expect(observer.close()).rejects.toThrow('RESPONSE_TOTAL_CAP');
});
