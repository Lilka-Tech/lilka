import { afterEach, expect, test } from 'bun:test';
import { createServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { createTRPCClient, createWSClient, wsLink } from '@trpc/client';
import { initTRPC } from '@trpc/server';
import WebSocket from 'ws';
import { attachLocalSubscriptions } from '../../../../../../src/server/shared/helpers/http/local-subscriptions';

const cleanup: Array<() => Promise<unknown> | undefined> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

test('multiplexes more than six subscriptions and cancels each independently', async () => {
  const t = initTRPC.context<{ userId: string }>().create();
  let active = 0;
  const router = t.router({
    events: t.procedure.subscription(async function* ({ ctx, signal }) {
      active++;
      try {
        yield ctx.userId;
        await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true }));
      } finally {
        active--;
      }
    }),
  });
  const server = createServer((_req, res) => res.end('ready'));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  let connections = 0;
  let connection: Duplex | undefined;
  server.on('upgrade', (_request, socket) => {
    connections++;
    connection = socket;
  });
  const transport = attachLocalSubscriptions(server, router, () => ({ userId: 'trusted-installation' }));
  cleanup.push(() => transport.close());
  const ws = createWSClient({
    url: `ws://127.0.0.1:${(server.address() as { port: number }).port}/trpc`,
    WebSocket: WebSocket as never,
    retryDelayMs: () => 10,
  });
  cleanup.push(() => ws.close());
  const client = createTRPCClient<typeof router>({ links: [wsLink({ client: ws })] });
  let deliveries = 0;
  const subscriptions: Array<{ unsubscribe(): void }> = [];
  await Promise.all(
    Array.from(
      { length: 12 },
      () =>
        new Promise<void>((resolve, reject) => {
          subscriptions.push(
            client.events.subscribe(undefined, {
              onData(value) {
                expect(value).toBe('trusted-installation');
                deliveries++;
                resolve();
              },
              onError: reject,
            }),
          );
        }),
    ),
  );
  expect(connections).toBe(1);
  expect(active).toBe(12);
  connection!.destroy();
  const reconnectDeadline = Date.now() + 3_000;
  while (deliveries < 24 && Date.now() < reconnectDeadline) await Bun.sleep(5);
  expect(deliveries).toBe(24);
  expect(connections).toBe(2);
  expect(active).toBe(12);
  subscriptions[0]!.unsubscribe();
  await Bun.sleep(30);
  expect(active).toBe(11);
  for (const subscription of subscriptions) subscription.unsubscribe();
  await Bun.sleep(30);
  expect(active).toBe(0);
});
