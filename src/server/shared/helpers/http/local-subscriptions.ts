/** Public installed tRPC adapter: public installed tRPC adapter, connection-scoped encoder. */
import type { Server } from 'node:http';
import type { AnyRouter, inferRouterContext } from '@trpc/server';
import { getWSConnectionHandler } from '@trpc/server/adapters/ws';
import { WebSocketServer } from 'ws';
import { BoundedWsSession, WS_SESSION } from './bounded-ws-session';
import { isAllowedLocalHost, isAllowedLocalOrigin } from './local-origin-policy';

export function attachLocalSubscriptions<TRouter extends AnyRouter>(
  server: Server,
  router: TRouter,
  createContext: () => inferRouterContext<TRouter> | Promise<inferRouterContext<TRouter>>,
) {
  const sessions = new Set<BoundedWsSession>();
  let closing = false;
  let settlementFailure: Error | undefined;
  let closePromise: Promise<void> | undefined;
  const wss = new WebSocketServer({ server, path: '/trpc', maxPayload: 1_048_576 });
  wss.on('connection', (client, request) => {
    if (closing || !isAllowedLocalOrigin(request.headers.origin) || !isAllowedLocalHost(request.headers.host)) {
      client.close(1008, 'FORBIDDEN_ORIGIN');
      return;
    }
    let session: BoundedWsSession;
    try {
      session = new BoundedWsSession(client);
      sessions.add(session);
      void session.settled.then(
        () => sessions.delete(session),
        () => {
          sessions.delete(session);
          settlementFailure ??= new Error('WS_SUBSCRIPTION_CLEANUP_FAILED');
        },
      );
    } catch {
      client.terminate();
      return;
    }
    const handler = getWSConnectionHandler({
      wss,
      router,
      createContext: async () => Object.assign(await createContext(), { [WS_SESSION]: session }),
      experimental_encoder: session.encoder,
      keepAlive: { enabled: true },
    });
    handler(client, request);
  });
  return {
    close(): Promise<void> {
      if (closePromise) return closePromise;
      closing = true;
      // Cache before side effects: Fastify propagates preClose to existing
      // plugins and invokes the same closure more than once during disposal.
      closePromise = Promise.resolve().then(async () => {
        const work = [...sessions].map((session) => session.settled);
        for (const client of wss.clients) client.terminate();
        const results = await Promise.allSettled([new Promise<void>((resolve, reject) => wss.close((error) => (error ? reject(error) : resolve()))), ...work]);
        const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
        if (!failures.length && settlementFailure) throw settlementFailure;
        if (failures.length === 1) throw failures[0].reason;
        if (failures.length)
          throw new AggregateError(
            failures.map((result) => result.reason),
            'WebSocket shutdown did not settle',
          );
      });
      return closePromise;
    },
  };
}
