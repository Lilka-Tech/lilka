/**  Install on Lilka Fastify instance BEFORE app.init(), not shared API server. */
import type { FastifyInstance } from 'fastify';
import { reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';
import { frameLedger } from './http-frame-ledger';
import { recordTransportWriteSettlement } from './transport-budget-state';
import { TransportOwner, transportOwner, transportStage } from './transport-owner';

export function installHttpOwnership(fastify: FastifyInstance) {
  fastify.addHook('onRoute', (route) => {
    if (!String(route.url).startsWith('/trpc/')) return;
    const original = route.handler;
    route.handler = async function (request, reply) {
      const owner = new TransportOwner(),
        ledger = frameLedger(owner);
      const query = request.query;
      const batch = query && typeof query === 'object' ? Reflect.get(query, 'batch') : undefined;
      if (batch === '1' || (Array.isArray(batch) && batch.includes('1'))) {
        owner.disallowObserver();
        ledger.boundedPayload = true;
      }
      if ([request.headers.accept, request.headers['trpc-accept']].some((value) => typeof value === 'string' && value.includes('application/jsonl')))
        ledger.kind = 'jsonl';
      const terminal = () => owner.transportEnded();
      reply.raw.once('finish', terminal);
      reply.raw.once('close', terminal);
      reply.raw.once('error', terminal);
      const raw = reply.raw,
        originalWrite = raw.write,
        nativeSocket = raw.socket;
      const pendingWrites = new Set<(error?: Error | null, kind?: 'ack' | 'disposed') => void>();
      const observeDisposedQueue = () => {
        queueMicrotask(() => {
          // Bun can omit a write callback after a premature HTTP close. This is
          // native queue DISPOSAL, not an acknowledgement or a timeout shortcut.
          // Do not settle unrelated SQL, body-cancel, serializer or handler work.
          if (!raw.closed || !raw.destroyed || raw.writableLength !== 0 || nativeSocket?.destroyed !== true) return;
          for (const finish of [...pendingWrites]) finish(new Error('HTTP_WRITE_QUEUE_DISPOSED'), 'disposed');
        });
      };
      raw.once('close', observeDisposedQueue);
      raw.once('error', observeDisposedQueue);
      nativeSocket?.once('close', observeDisposedQueue);
      void owner.settled.then(() => nativeSocket?.removeListener('close', observeDisposedQueue));
      type Callback = (error?: Error | null) => void;
      function write(chunk: unknown, callback?: Callback): boolean;
      function write(chunk: unknown, encoding: BufferEncoding, callback?: Callback): boolean;
      function write(chunk: unknown, encoding?: BufferEncoding | Callback, callback?: Callback): boolean {
        if (owner.closed || raw.destroyed || raw.writableEnded) throw new Error('TRANSPORT_CLOSED');
        if (typeof chunk !== 'string' && !(chunk instanceof Uint8Array)) throw new TypeError('Unsupported HTTP write payload');
        const cb = typeof encoding === 'function' ? encoding : callback;
        let leases: ReturnType<typeof ledger.acceptWrite>;
        try {
          leases = ledger.acceptWrite(chunk);
        } catch (error) {
          raw.destroy(error instanceof Error ? error : Error('HTTP_FRAME_INVALID'));
          throw error;
        }
        // Actual callback descriptors and fixed heartbeat/control bytes must
        // remain bounded even when peer keeps socket open but never reads.
        const length = typeof chunk === 'string' ? chunk.length : chunk.byteLength;
        const writeBytes = 256 + Math.min(length * 3, 4096);
        const releaseWrite = owner.register(reserveStreamBytes(transportStage, writeBytes), writeBytes);
        const done = owner.holdWork('socket-write');
        let settled = false;
        const finish = (error?: Error | null, kind: 'ack' | 'disposed' = 'ack') => {
          if (settled) return;
          settled = true;
          pendingWrites.delete(finish);
          recordTransportWriteSettlement(kind);
          try {
            for (const lease of leases) lease.release();
            cb?.(error);
          } finally {
            releaseWrite();
            done();
          }
        };
        pendingWrites.add(finish);
        try {
          return originalWrite.call(raw, chunk, typeof encoding === 'string' ? encoding : 'utf8', finish);
        } catch (error) {
          finish(error instanceof Error ? error : Error('HTTP_WRITE_FAILED'));
          throw error;
        }
      }
      raw.write = write;
      try {
        // Keep original Fastify this binding, actual adapter handler and its await.
        return await owner.run(() => original.call(this, request, reply));
      } finally {
        if (raw.destroyed || raw.writableFinished) terminal();
        owner.handlerSettled();
      }
    };
  });
  fastify.addHook('onSend', async (_request, _reply, payload) => {
    const owner = transportOwner();
    if (!owner || !(payload instanceof Response) || !payload.body) return payload;
    const reader = payload.body.getReader();
    const releaseBody = owner.holdWork('body-lifetime');
    let bodyDone = false;
    let cancellation: Promise<void> | undefined;
    const finishBody = () => {
      if (bodyDone) return;
      bodyDone = true;
      _reply.raw.removeListener('close', onRawClose);
      _reply.raw.removeListener('error', onRawClose);
      releaseBody();
    };
    const cancel = (reason?: unknown): Promise<void> => {
      if (cancellation) return cancellation;
      const done = owner.holdWork('body-cancel');
      cancellation = owner
        .run(() => reader.cancel(reason))
        .finally(() => {
          done();
          finishBody();
        });
      void cancellation.catch(() => undefined);
      return cancellation;
    };
    const onRawClose = () => {
      void cancel(new Error('TRANSPORT_CLOSED')).catch(() => undefined);
    };
    // Fastify's EOS callback can miss an already-closed response or a deferred
    // onSend hook. The body lifetime is held BEFORE registering close listeners.
    _reply.raw.once('close', onRawClose);
    _reply.raw.once('error', onRawClose);
    if (_reply.raw.destroyed || owner.closed) onRawClose();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const done = owner.holdWork('body-read');
        try {
          if (owner.closed) {
            await cancel();
            controller.close();
            return;
          }
          const result = await owner.run(() => reader.read());
          if (result.done) {
            controller.close();
            finishBody();
          } else controller.enqueue(result.value);
        } catch (error) {
          await cancel(error).catch(() => undefined);
          controller.error(error);
        } finally {
          done();
        }
      },
      cancel,
    });
    return new Response(body, { status: payload.status, statusText: payload.statusText, headers: payload.headers });
  });
}
