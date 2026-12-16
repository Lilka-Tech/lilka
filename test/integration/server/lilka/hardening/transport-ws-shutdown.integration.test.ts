/** Real WebSocket tRPC subscriptions, backpressure overflow, and Nest/Fastify shutdown ownership. */
import { describe, expect, test } from 'bun:test';
import { createServer } from 'node:http';
import { Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { initTRPC } from '@trpc/server';
import WebSocket, { WebSocketServer } from 'ws';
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

let shutdownCalls = 0;
@Injectable()
class ShutdownSentinel implements OnApplicationShutdown {
  onApplicationShutdown() {
    shutdownCalls++;
  }
}
@Module({ providers: [ShutdownSentinel] })
class ShutdownFixtureModule {}

describe('WebSocket bounded session ownership and overflow handling', () => {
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
      wss = new WebSocketServer({ server });
    const observed = gate(),
      callbackRelease = gate();
    let session: BoundedWsSession | undefined;
    let sendDone: Promise<void> | undefined;
    wss.on('connection', (socket) => {
      const original = socket.send.bind(socket);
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
});

describe('Nest/Fastify local subscriptions shutdown invariants', () => {
  test('real Nest/Fastify root and nested preClose hooks share one actual WS close and reach application shutdown exactly once', async () => {
    shutdownCalls = 0;
    const app = await NestFactory.create<NestFastifyApplication>(ShutdownFixtureModule, new FastifyAdapter(), { logger: false });
    const fastify = app.getHttpAdapter().getInstance();
    let preCloseCalls = 0;
    fastify.register(async (child) => {
      child.get('/fixture', async () => ({ ok: true }));
      await child.register(async (grandchild) => {
        grandchild.get('/nested-fixture', async () => ({ ok: true }));
      });
    });
    await app.init();
    const t = initTRPC.create(),
      subscriptions = attachLocalSubscriptions(app.getHttpServer(), t.router({ ping: t.procedure.query(() => true) }), () => ({}));
    fastify.addHook('preClose', async () => {
      preCloseCalls++;
      await subscriptions.close();
    });
    await app.listen(0, '127.0.0.1');
    await app.close();
    expect(preCloseCalls).toBeGreaterThan(1);
    expect(shutdownCalls).toBe(1);
  });

  test('Nest close waits already-disconnected subscription next and actual finalizer before shutdown hooks', async () => {
    shutdownCalls = 0;
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const app = await NestFactory.create<NestFastifyApplication>(ShutdownFixtureModule, new FastifyAdapter(), { logger: false });
    const started = gate(),
      nextRelease = gate(),
      finallyStarted = gate(),
      finallyRelease = gate();
    const t = initTRPC.context<{ [WS_SESSION]?: BoundedWsSession }>().create(),
      policy = new TransportResourceMiddleware();
    const router = t.router({
      stream: t.procedure
        .use(async (options) => (await policy.use({ ...options, input: undefined })) as Awaited<ReturnType<typeof options.next>>)
        .subscription(async function* () {
          const owner = transportOwner();
          expect(owner?.closed).toBe(false);
          owner?.accept({ fixture: 'held-next' }, reserveStreamBytes(replayStreamBudget, 128));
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
    await app.init();
    const subscriptions = attachLocalSubscriptions(app.getHttpServer(), router, () => ({}));
    app
      .getHttpAdapter()
      .getInstance()
      .addHook('preClose', async () => {
        await subscriptions.close();
      });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') throw Error('ADDRESS');
    const client = new WebSocket(`ws://127.0.0.1:${address.port}/trpc`);
    let closing: Promise<void> | undefined;
    try {
      await opened(client);
      client.send(JSON.stringify({ id: 1, method: 'subscription', params: { path: 'stream', input: null } }));
      await started.promise;
      const disconnected = closed(client);
      client.terminate();
      await disconnected;
      let completed = false;
      closing = app.close().then(() => {
        completed = true;
      });
      const first = subscriptions.close();
      expect(subscriptions.close()).toBe(first);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(completed).toBe(false);
      expect(shutdownCalls).toBe(0);
      expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(baseline);
      nextRelease.release();
      await finallyStarted.promise;
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(completed).toBe(false);
      expect(shutdownCalls).toBe(0);
      finallyRelease.release();
      await closing;
      expect(shutdownCalls).toBe(1);
      expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
    } finally {
      nextRelease.release();
      finallyRelease.release();
      client.terminate();
      await (closing ?? app.close());
    }
  });

  test('singleflight propagates actual close callback failure without retrying or swallowing it', async () => {
    const server = createServer(),
      t = initTRPC.create(),
      subscriptions = attachLocalSubscriptions(server, t.router({ ping: t.procedure.query(() => true) }), () => ({}));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const original = WebSocketServer.prototype.close,
      expected = Error('FIXTURE_CLOSE_CALLBACK_FAILURE');
    let calls = 0;
    WebSocketServer.prototype.close = function (callback) {
      calls++;
      return original.call(this, (error) => callback?.(error ?? expected));
    };
    try {
      const first = subscriptions.close();
      expect(subscriptions.close()).toBe(first);
      await expect(first).rejects.toBe(expected);
      await expect(subscriptions.close()).rejects.toBe(expected);
      expect(calls).toBe(1);
    } finally {
      WebSocketServer.prototype.close = original;
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  });

  test('session reports rejected actual iterator return only after reclaiming ownership', async () => {
    const server = createServer(),
      wss = new WebSocketServer({ server }),
      ready = gate();
    let session: BoundedWsSession | undefined;
    wss.on('connection', (socket) => {
      session = new BoundedWsSession(socket);
      ready.release();
    });
    const port = await listen(server);
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    await opened(client);
    await ready.promise;
    const baseline = desktopStreamBudget.snapshot().usedBytes,
      release = gate(),
      owner = session!.createOwner();
    const iterable: AsyncIterable<string> = {
      [Symbol.asyncIterator]() {
        return {
          next: async () => ({ done: false, value: 'x' }),
          return: async () => {
            await release.promise;
            throw Error('ACTUAL_ITERATOR_RETURN_FAILURE');
          },
        };
      },
    };
    const iterator = session!.wrap(iterable, owner)[Symbol.asyncIterator]();
    owner.handlerSettled();
    const returned = iterator.return!();
    void returned.catch(() => {});
    const disconnected = closed(client);
    client.terminate();
    await disconnected;
    let settled = false;
    void session!.settled.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await Promise.resolve();
    expect(settled).toBe(false);
    release.release();
    await expect(returned).rejects.toThrow('ACTUAL_ITERATOR_RETURN_FAILURE');
    await expect(session!.settled).rejects.toThrow('WS_SUBSCRIPTION_CLEANUP_FAILED');
    expect(desktopStreamBudget.snapshot().usedBytes).toBeLessThan(baseline);
    await new Promise<void>((resolve, reject) => wss.close((error) => (error ? reject(error) : resolve())));
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });
});
