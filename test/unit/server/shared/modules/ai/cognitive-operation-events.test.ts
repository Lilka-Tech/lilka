import { expect, test } from 'bun:test';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { bindCognitiveOperationEvents, publishCognitiveOperation, withCognitiveOperationSource } from '@/server/shared/modules/ai/cognitive-operation-events';
import type { CognitiveOperationChunk } from '@/server/shared/types/cognitive-operation-event';

const payload = { operation: 'loop' as const, source: 'explicit' as const, outcome: 'requested' as const };
const parent = '11111111-1111-4111-8111-111111111111';
const child = '22222222-2222-4222-8222-222222222222';
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function collect<R>(stream: AsyncGenerator<unknown, R>) {
  const events: unknown[] = [];
  let next = await stream.next();
  while (!next.done) {
    events.push(next.value);
    next = await stream.next();
  }
  return { events, result: next.value };
}

test('CRU-27 no-project telemetry reaches the stream before a pending generation completes and preserves its return', async () => {
  const release = deferred<void>();
  const telemetry = new DecisionTelemetryService();
  const stream = bindCognitiveOperationEvents(
    (async function* () {
      await telemetry.recordCognitiveOperation(payload);
      await release.promise;
      yield { type: 'text', text: 'answer' };
      return { text: 'answer' };
    })(),
    { agentId: parent },
  );
  const first = await stream.next();
  expect(first).toMatchObject({ done: false, value: { type: 'cognitive-operation', payload: { ...payload, agentId: parent } } });
  release.resolve();
  expect(await collect(stream)).toEqual({ events: [{ type: 'text', text: 'answer' }], result: { text: 'answer' } });
});

test('independent concurrent runs isolate events and child scope retains its source in the parent stream', async () => {
  const release = deferred<void>();
  const first = bindCognitiveOperationEvents(
    (async function* () {
      await release.promise;
      publishCognitiveOperation(payload);
      yield 'first';
      return 1;
    })(),
    { agentId: parent },
  );
  const second = bindCognitiveOperationEvents(
    (async function* () {
      publishCognitiveOperation(payload);
      const nested = withCognitiveOperationSource({ agentId: parent }, () =>
        bindCognitiveOperationEvents(
          (async function* () {
            publishCognitiveOperation({ ...payload, operation: 'memory_selection' });
            yield 'child';
            return 9;
          })(),
        ),
      );
      yield* nested;
      release.resolve();
      return 2;
    })(),
    { agentId: child },
  );
  const [a, b] = await Promise.all([collect(first), collect(second)]);
  expect(a.result).toBe(1);
  expect(b.result).toBe(2);
  const eventsA = a.events.filter((item) => typeof item === 'object') as CognitiveOperationChunk[];
  const eventsB = b.events.filter((item) => typeof item === 'object') as CognitiveOperationChunk[];
  expect(eventsA.map((item) => item.payload.agentId)).toEqual([parent]);
  expect(eventsB.map((item) => item.payload.agentId)).toEqual([child, parent]);
  expect(new Set([...eventsA, ...eventsB].map((item) => item.eventId)).size).toBe(3);
});

test('journal and stream receive the same allowlisted payload without provider secrets', async () => {
  const written: unknown[] = [];
  const telemetry = new DecisionTelemetryService({
    appendExecutionEvent: async (_id: string, event: unknown) => {
      written.push(event);
    },
  } as never);
  const stream = bindCognitiveOperationEvents(
    // biome-ignore lint/correctness/useYield: This stream emits only audit events before completion.
    (async function* () {
      await telemetry.recordCognitiveOperation({
        ...payload,
        traceId: 'trace',
        modelCallId: 'call',
        apiKey: 'never-expose',
        provider: { authorization: 'secret' },
      } as never);
      return 'done';
    })(),
  );
  const result = await collect(stream);
  expect(result.events).toHaveLength(1);
  expect((result.events[0] as CognitiveOperationChunk).payload).toEqual(payload);
  expect(written).toEqual([
    {
      type: 'cognitive.operation',
      modelCallId: 'call',
      idempotencyKey: `cognitive:${(result.events[0] as CognitiveOperationChunk).eventId}`,
      payload: { ...payload, eventId: (result.events[0] as CognitiveOperationChunk).eventId },
    },
  ]);
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(JSON.stringify(written)).not.toContain('never-expose');
});

test('queued events are delivered before source errors and iterator return executes its cleanup in the bound context', async () => {
  const failure = bindCognitiveOperationEvents(
    // biome-ignore lint/correctness/useYield: The source fails before yielding any content.
    (async function* () {
      publishCognitiveOperation(payload);
      throw new Error('engine stopped');
    })(),
  );
  expect((await failure.next()).value).toMatchObject({ type: 'cognitive-operation' });
  await expect(failure.next()).rejects.toThrow('engine stopped');
  let cleaned = false;
  const stream = bindCognitiveOperationEvents(
    (async function* () {
      try {
        yield 'initial';
        return 'normal';
      } finally {
        cleaned = true;
        publishCognitiveOperation({ ...payload, outcome: 'completed' });
      }
    })(),
  );
  expect(await stream.next()).toEqual({ done: false, value: 'initial' });
  await stream.return('cancelled');
  expect(cleaned).toBe(true);
});

test('invalid event payloads never reach a sink', async () => {
  const stream = bindCognitiveOperationEvents(
    (async function* () {
      expect(() => publishCognitiveOperation({ ...payload, operation: 'invented' } as never)).toThrow();
      return true;
    })(),
  );
  expect(await collect(stream)).toEqual({ events: [], result: true });
});

test('cancellation preserves queued audit events from generator cleanup before propagating the abort', async () => {
  const abort = new AbortController();
  const stream = bindCognitiveOperationEvents(
    (async function* () {
      try {
        publishCognitiveOperation(payload);
        await new Promise<never>((_resolve, reject) => abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true }));
        yield 'unreachable';
      } finally {
        publishCognitiveOperation({ ...payload, outcome: 'rejected', reason: 'cancelled' });
      }
    })(),
    { agentId: parent },
  );
  expect((await stream.next()).value).toMatchObject({ payload: { outcome: 'requested' } });
  const next = stream.next();
  abort.abort(new Error('user cancelled'));
  expect((await next).value).toMatchObject({ payload: { agentId: parent, outcome: 'rejected', reason: 'cancelled' } });
  await expect(stream.next()).rejects.toThrow('user cancelled');
});

test('the persistence observer sees audit events before the source commits its own return value', async () => {
  const persisted: CognitiveOperationChunk[] = [];
  const stream = bindCognitiveOperationEvents(
    (async function* () {
      publishCognitiveOperation(payload);
      yield 'working';
      return persisted.map((event) => event.eventId);
    })(),
    {
      onEvent: (event) => {
        persisted.push(event);
      },
    },
  );
  const result = await collect(stream);
  expect(result.result).toEqual([(result.events[0] as CognitiveOperationChunk).eventId]);
});
