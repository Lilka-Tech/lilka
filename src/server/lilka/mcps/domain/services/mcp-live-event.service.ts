import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';

/**
 * Broadcasts a global "MCP inventory changed" signal so the tRPC subscription can
 * re-emit the full MCP list. The payload is intentionally empty: consumers always
 * re-query the authoritative list (connectionStatus + tools) on each signal, which
 * keeps the service free of per-entity buffering and sequencing.
 */
@Injectable()
export class McpLiveEventService {
  private static readonly EVENT_NAME = 'mcps.changed';

  private readonly emitter = new EventEmitter();

  constructor() {
    // Multiple console tabs/windows may subscribe concurrently.
    this.emitter.setMaxListeners(100);
  }

  /** Signal that the MCP inventory (records, connection state, or tools) changed. */
  publishChanged(): void {
    this.emitter.emit(McpLiveEventService.EVENT_NAME);
  }

  /**
   * Yields once per change signal until the caller aborts.
   *
   * The emitter listener is attached eagerly, at call time, rather than lazily on the
   * first `next()`. Callers (the router) take an async DB snapshot before draining this
   * iterable; attaching the listener up front guarantees any `publishChanged()` fired
   * during that snapshot window is captured and delivered instead of being lost.
   */
  subscribe(signal?: AbortSignal): AsyncIterable<void> {
    const iterator = on(this.emitter, McpLiveEventService.EVENT_NAME) as AsyncIterableIterator<unknown[]>;
    const abortCleanup = () => {
      void iterator.return?.(undefined);
    };
    signal?.addEventListener('abort', abortCleanup);

    async function* drain(): AsyncGenerator<void> {
      try {
        for await (const _ of iterator) {
          yield;
        }
      } finally {
        signal?.removeEventListener('abort', abortCleanup);
        await iterator.return?.(undefined);
      }
    }

    return drain();
  }
}
