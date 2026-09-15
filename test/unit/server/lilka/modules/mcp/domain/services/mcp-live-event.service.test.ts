import { describe, expect, it } from 'bun:test';
import { McpLiveEventService } from '@/server/lilka/mcps/domain/services/mcp-live-event.service';

describe('McpLiveEventService', () => {
  it('delivers a change signal to a subscriber', async () => {
    const service = new McpLiveEventService();
    const iterator = service.subscribe()[Symbol.asyncIterator]();

    setTimeout(() => service.publishChanged(), 10);

    const next = await iterator.next();
    expect(next.done).toBe(false);
    await iterator.return?.();
  });

  it('fans out a single change signal to multiple subscribers', async () => {
    const service = new McpLiveEventService();
    const first = service.subscribe()[Symbol.asyncIterator]();
    const second = service.subscribe()[Symbol.asyncIterator]();

    setTimeout(() => service.publishChanged(), 10);

    const [a, b] = await Promise.all([first.next(), second.next()]);
    expect(a.done).toBe(false);
    expect(b.done).toBe(false);
    await first.return?.();
    await second.return?.();
  });

  it('ends the iterator when the abort signal fires without leaking listeners', async () => {
    const service = new McpLiveEventService();
    const controller = new AbortController();
    const iterator = service.subscribe(controller.signal)[Symbol.asyncIterator]();

    const pending = iterator.next();
    controller.abort();
    const result = await pending;

    expect(result.done).toBe(true);
    // Emitter should have no lingering listeners for the change event.
    expect((service as any).emitter.listenerCount('mcps.changed')).toBe(0);
  });

  it('attaches its listener eagerly at subscribe() time so signals before the first next() are not lost', async () => {
    const service = new McpLiveEventService();
    const iterable = service.subscribe();

    // The listener must be registered by the call to subscribe() itself, before any
    // next(). This mirrors the router taking an async snapshot between subscribe() and
    // draining: a change fired in that window must still be delivered.
    expect((service as any).emitter.listenerCount('mcps.changed')).toBe(1);

    service.publishChanged();

    const iterator = iterable[Symbol.asyncIterator]();
    const next = await iterator.next();
    expect(next.done).toBe(false);
    await iterator.return?.();
  });
});
