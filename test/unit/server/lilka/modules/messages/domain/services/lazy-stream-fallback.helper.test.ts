import { describe, expect, it } from 'bun:test';
import { primeAsyncGenerator } from '@/server/lilka/messages/domain/services/lazy-stream-fallback.helper';

describe('primeAsyncGenerator', () => {
  it('surfaces a lazy provider failure from the first next()', async () => {
    let cleanedUp = false;
    async function* failing() {
      try {
        if (Date.now() > 0) throw new Error('provider timeout');
        yield 'unreachable';
      } finally {
        cleanedUp = true;
      }
    }

    await expect(primeAsyncGenerator(failing())).rejects.toThrow('provider timeout');
    expect(cleanedUp).toBeTrue();
  });

  it('keeps observational metadata inside the fallback boundary', async () => {
    let cleanedUp = false;
    async function* failingAfterMetadata() {
      try {
        yield { type: 'stream-event', eventType: 'start' };
        throw new Error('ECONNRESET');
      } finally {
        cleanedUp = true;
      }
    }

    await expect(primeAsyncGenerator(failingAfterMetadata())).rejects.toThrow('ECONNRESET');
    expect(cleanedUp).toBeTrue();
  });

  it('replays the primed item exactly once and preserves the return value', async () => {
    async function* stream(): AsyncGenerator<string, string, unknown> {
      yield 'first';
      yield 'second';
      return 'done';
    }
    const primed = await primeAsyncGenerator(stream());
    expect(await primed.next()).toEqual({ done: false, value: 'first' });
    expect(await primed.next()).toEqual({ done: false, value: 'second' });
    expect(await primed.next()).toEqual({ done: true, value: 'done' });
  });
});
