/**  First global middleware, before SQLite isolation middleware. */
import { Injectable } from '@nestjs/common';
import type { MiddlewareOptions, MiddlewareResponse, TRPCMiddleware } from 'nestjs-trpc';
import { type BoundedWsSession, WS_SESSION } from './bounded-ws-session';
import { frameLedger } from './http-frame-ledger';
import { transportOwner } from './transport-owner';

@Injectable()
export class TransportResourceMiddleware implements TRPCMiddleware {
  async use(options: MiddlewareOptions): MiddlewareResponse {
    const httpOwner = transportOwner();
    if (httpOwner) {
      return httpOwner.operation(async () => {
        const ledger = frameLedger(httpOwner);
        if (options.type === 'subscription') ledger.kind = 'sse';
        const result = await options.next();
        if (!result.ok) return result;
        if (options.type === 'subscription') {
          if (result.data !== null && typeof result.data === 'object' && Symbol.asyncIterator in result.data)
            return { ...result, data: ledger.wrap(result.data as AsyncIterable<unknown>) };
          throw new Error('BOUNDED_HTTP_REQUIRES_ASYNC_ITERABLE');
        }
        ledger.captureResult(result.data);
        return result;
      });
    }
    const session = Reflect.get(options.ctx, WS_SESSION) as BoundedWsSession | undefined;
    if (!session) return options.next(); // direct internal calls, not HTTP/WS
    const owner = session.createOwner();
    let subscriptionTransferred = false;
    try {
      const result = await owner.operation(() => options.next());
      if (!result.ok) owner.transportEnded();
      if (result.ok && options.type === 'subscription') {
        const data = result.data;
        if (data !== null && typeof data === 'object' && Symbol.asyncIterator in data) {
          const wrapped = session.wrap(data as AsyncIterable<unknown>, owner);
          subscriptionTransferred = true;
          return { ...result, data: wrapped };
        }
        // Existing Lilka endpoints return async iterables. Observable support
        // requires the same conversion used by tRPC, rather than unbounded queue.
        throw new Error('BOUNDED_WS_REQUIRES_ASYNC_ITERABLE');
      }
      if (result.ok && options.type !== 'subscription') session.captureResult(result.data, owner);
      return result;
    } finally {
      owner.handlerSettled();
      if (!subscriptionTransferred && !owner.hasPayload) owner.transportEnded();
    }
  }
}
