import { expect, test } from 'bun:test';
import { Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { initTRPC } from '@trpc/server';
import { attachLocalSubscriptions } from '@/server/shared/helpers/http/local-subscriptions';

let shutdownCalls = 0;
@Injectable()
class ShutdownSentinel implements OnApplicationShutdown {
  onApplicationShutdown() {
    shutdownCalls++;
  }
}
@Module({ providers: [ShutdownSentinel] })
class ShutdownFixtureModule {}
test('real Nest/Fastify root and nested preClose hooks share one actual WS close and reach application shutdown exactly once', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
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

import WebSocket from 'ws';
import { BoundedWsSession, WS_SESSION } from '@/server/shared/helpers/http/bounded-ws-session';
import { desktopStreamBudget, replayStreamBudget, reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';
import { transportOwner } from '@/server/shared/helpers/http/transport-owner';
import { TransportResourceMiddleware } from '@/server/shared/helpers/http/transport-resource.middleware';

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
test('Nest close waits already-disconnected subscription next and actual finalizer before shutdown hooks', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw Error('H01_REQUIRED');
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
    await new Promise<void>((resolve, reject) => {
      client.once('open', resolve);
      client.once('error', reject);
    });
    client.send(JSON.stringify({ id: 1, method: 'subscription', params: { path: 'stream', input: null } }));
    await started.promise;
    const disconnected = new Promise<void>((resolve) => client.once('close', () => resolve()));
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

import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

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
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('ADDRESS');
  const client = new WebSocket(`ws://127.0.0.1:${address.port}`);
  await new Promise<void>((resolve, reject) => {
    client.once('open', resolve);
    client.once('error', reject);
  });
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
  const disconnected = new Promise<void>((resolve) => client.once('close', () => resolve()));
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
