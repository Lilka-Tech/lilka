/** Private integration fixture. Uses real installed getWSConnectionHandler and ws. */
import { expect, test } from 'bun:test';
import { createServer } from 'node:http';
import { initTRPC } from '@trpc/server';
import WebSocket from 'ws';
import { BoundedWsSession, WS_SESSION } from '@/server/shared/helpers/http/bounded-ws-session';
import { attachLocalSubscriptions } from '@/server/shared/helpers/http/local-subscriptions';
import { desktopStreamBudget, replayStreamBudget, reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';
import { type TransportOwner, transportOwner, transportSnapshot } from '@/server/shared/helpers/http/transport-owner';
import { TransportResourceMiddleware } from '@/server/shared/helpers/http/transport-resource.middleware';

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
function listen(server: ReturnType<typeof createServer>) {
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') reject(Error('ADDRESS'));
      else resolve(address.port);
    });
  });
}
function opened(client: WebSocket) {
  return new Promise<void>((resolve, reject) => {
    client.once('open', resolve);
    client.once('error', reject);
  });
}
function closed(client: WebSocket) {
  return new Promise<void>((resolve) => client.once('close', () => resolve()));
}

test('real adapter overflow terminates bounded subscription and actually closes producer, no infinite response loop', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const server = createServer();
  const started = gate(),
    producerEnded = gate(),
    releaseProducer = gate();
  let produced = 0;
  const t = initTRPC.context<{ [WS_SESSION]?: BoundedWsSession }>().create();
  const policy = new TransportResourceMiddleware();
  const base = t.procedure.use(async (options) => (await policy.use({ ...options, input: undefined })) as Awaited<ReturnType<typeof options.next>>);
  const router = t.router({
    stream: base.subscription(() => {
      async function* producer() {
        try {
          started.release();
          await releaseProducer.promise;
          for (;;) {
            produced++;
            yield { type: 'text-delta', text: 'x'.repeat(60000), index: produced };
          }
        } finally {
          producerEnded.release();
        }
      }
      return producer();
    }),
  });
  const transport = attachLocalSubscriptions(server, router, () => ({}));
  const port = await listen(server),
    client = new WebSocket(`ws://127.0.0.1:${port}/trpc`);
  try {
    await opened(client);
    client.send(JSON.stringify({ id: 1, method: 'subscription', params: { path: 'stream', input: null } }));
    await started.promise;
    // Global pressure is real aggregate; no per-test budget override.
    const fill = desktopStreamBudget.reserve(desktopStreamBudget.maxBytes - desktopStreamBudget.snapshot().usedBytes - 128 * 1024);
    const done = closed(client);
    releaseProducer.release();
    try {
      await done;
      await producerEnded.promise;
    } finally {
      fill();
    }
    expect(produced).toBeLessThanOrEqual(2);
    expect(transportSnapshot().usedBytes).toBeLessThanOrEqual(transportSnapshot().maxBytes);
  } finally {
    releaseProducer.release();
    client.terminate();
    await transport.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});

test('actual send callback owns encoded payload until it settles; socket close alone is insufficient', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const server = createServer(),
    wss = new (await import('ws')).WebSocketServer({ server });
  const observed = gate(),
    callbackRelease = gate();
  let session: BoundedWsSession | undefined;
  let sendDone: Promise<void> | undefined;
  wss.on('connection', (socket) => {
    const original = socket.send.bind(socket);
    // Test seam delays acknowledgement after the REAL driver send callback.
    // This is conservative ownership; the actual wire payload is not fabricated.
    socket.send = (data, options, callback) => {
      const cb = typeof options === 'function' ? options : callback;
      original(data, (error) => {
        sendDone = callbackRelease.promise.then(() => cb?.(error));
        observed.release();
      });
    };
    session = new BoundedWsSession(socket);
    socket.send(session.encoder.encode({ id: 1, result: { type: 'data', data: { text: 'real-wire'.repeat(10000) } } }));
  });
  const port = await listen(server),
    client = new WebSocket(`ws://127.0.0.1:${port}`);
  try {
    await opened(client);
    await observed.promise;
    expect(transportSnapshot().usedBytes).toBeGreaterThan(4096);
    const done = closed(client);
    client.terminate();
    await done;
    expect(transportSnapshot().usedBytes).toBeGreaterThan(4096);
    let sessionSettled = false;
    void session?.settled.then(() => {
      sessionSettled = true;
    });
    await Promise.resolve();
    expect(sessionSettled).toBe(false);
    callbackRelease.release();
    await sendDone;
    await session?.settled;
    expect(sessionSettled).toBe(true);
  } finally {
    callbackRelease.release();
    client.terminate();
    await new Promise<void>((resolve, reject) => wss.close((error) => (error ? reject(error) : resolve())));
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});

test('real WS subscription retains owner and ALS through late next and held actual finalizer after disconnect', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes,
    server = createServer();
  const started = gate(),
    nextRelease = gate(),
    finallyStarted = gate(),
    finallyRelease = gate();
  let captured: TransportOwner | undefined;
  const t = initTRPC.context<{ [WS_SESSION]?: BoundedWsSession }>().create(),
    policy = new TransportResourceMiddleware();
  const router = t.router({
    stream: t.procedure
      .use(async (options) => (await policy.use({ ...options, input: undefined })) as Awaited<ReturnType<typeof options.next>>)
      .subscription(async function* () {
        captured = transportOwner();
        expect(captured?.closed).toBe(false);
        captured?.assertOpen();
        captured?.accept({ source: 'actual-subscription-owner' }, reserveStreamBytes(replayStreamBudget, 128));
        started.release();
        try {
          await nextRelease.promise;
          yield 'LATE';
        } finally {
          finallyStarted.release();
          await finallyRelease.promise;
        }
      }),
  });
  const transport = attachLocalSubscriptions(server, router, () => ({})),
    port = await listen(server),
    client = new WebSocket(`ws://127.0.0.1:${port}/trpc`);
  try {
    await opened(client);
    client.send(JSON.stringify({ id: 1, method: 'subscription', params: { path: 'stream', input: null } }));
    await started.promise;
    expect(captured).toBeDefined();
    const ended = closed(client);
    client.terminate();
    await ended;
    expect(transportSnapshot().usedBytes).toBeGreaterThanOrEqual(8192);
    nextRelease.release();
    await finallyStarted.promise;
    let settled = false;
    void captured?.settled.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    finallyRelease.release();
    await captured?.settled;
  } finally {
    nextRelease.release();
    finallyRelease.release();
    client.terminate();
    await transport.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});
