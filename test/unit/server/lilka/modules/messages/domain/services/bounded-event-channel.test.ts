import { describe, expect, test } from 'bun:test';
import { BoundedEventChannel } from '@/server/lilka/messages/domain/services/bounded-event-channel';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { StreamResourceBudget, StreamRunRetention, waitForStreamOperation } from '@/server/shared/helpers/http/stream-resource-budget';

const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
describe('A02/A04 bounded channel and journal', () => {
  test('SC19 consumer AND writer slow together do not drain 2000 source tool results', async () => {
    let releaseWriter!: () => void;
    let releaseConsumer!: () => void;
    const writer = new Promise<void>((resolve) => {
      releaseWriter = resolve;
    });
    const consumerGate = new Promise<void>((resolve) => {
      releaseConsumer = resolve;
    });
    const budget = new StreamResourceBudget(32 * 1024);
    const channel = new BoundedEventChannel<any>({ maxBytes: 2048, budget });
    const durable: any[] = [];
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async ({ parts }: any) => {
          await writer;
          durable.push(...parts);
        },
      } as any,
      'epoch',
      'call',
      2,
      2048,
      { budget },
    );
    let drained = 0;
    const producer = (async () => {
      for (let index = 0; index < 2000; index++) {
        const chunk = { type: 'tool-result', toolCallId: `tool${index}`, toolName: 'fixture', output: `${index}` };
        await buffer.append(chunk);
        await channel.push(chunk);
        drained++;
      }
      await buffer.flush();
      channel.close();
    })();
    const seen: any[] = [];
    const consumer = (async () => {
      await consumerGate;
      for await (const event of channel) seen.push(event);
    })();
    await pause();
    expect(drained).toBeLessThan(10);
    expect(channel.snapshot().queuedBytes).toBeLessThanOrEqual(2048);
    expect(budget.snapshot().usedBytes).toBeLessThanOrEqual(32 * 1024);
    releaseConsumer();
    await pause();
    expect(drained).toBeLessThan(10);
    releaseWriter();
    await Promise.all([producer, consumer]);
    expect(seen).toHaveLength(2000);
    expect(durable).toHaveLength(2000);
    expect(seen.map((item) => item.toolCallId)).toEqual(durable.map((part) => part.payload.toolCallId));
    expect(budget.snapshot().usedBytes).toBe(0);
  });

  test('SC22 cancellation unblocks pending producers and releases queued/global capacity', async () => {
    const budget = new StreamResourceBudget(4096);
    const abort = new AbortController();
    const channel = new BoundedEventChannel({ maxBytes: 600, budget, signal: abort.signal });
    await channel.push({ text: 'first' });
    const pending = channel.push({ text: 'x'.repeat(100) });
    await pause();
    expect(channel.snapshot().waitingProducers).toBe(1);
    abort.abort(new Error('fixture cancel'));
    await expect(pending).rejects.toThrow('fixture cancel');
    expect(budget.snapshot().usedBytes).toBe(0);
  });

  test('oversize/global overflow are explicit, bounded errors; consumer return releases the held event', async () => {
    const budget = new StreamResourceBudget(1000);
    const channel = new BoundedEventChannel<any>({ maxBytes: 800, budget });
    await expect(channel.push({ text: 'x'.repeat(1000) })).rejects.toThrow('exceeds');
    await channel.push({ text: 'x'.repeat(100) });
    await expect(channel.push({ text: 'x'.repeat(200) })).rejects.toThrow('budget exceeded');
    const iterator = channel[Symbol.asyncIterator]();
    await iterator.next();
    expect(budget.snapshot().usedBytes).toBeGreaterThan(0);
    await iterator.return(undefined);
    expect(budget.snapshot().usedBytes).toBe(0);
  });
  test('run transcript budget coalesces 40k deltas, keeps semantic parts, fails explicitly and clears reservations', () => {
    const budget = new StreamResourceBudget(10 * 1024 * 1024);
    const retention = new StreamRunRetention(8 * 1024 * 1024, budget);
    const parts: Array<{ type: string; text: string }> = [];
    try {
      for (let index = 0; index < 40000; index++) retention.append(parts, { type: 'text-delta', text: 'ab' });
      expect(parts.length).toBeLessThan(10);
      expect(parts.map((part) => part.text).join('')).toBe('ab'.repeat(40000));
      // 40k deltas of 2 bytes = 80 KB raw text; 4x allowance without phantom +64/delta stays well under 512 KiB.
      expect(retention.snapshot().retainedBytes).toBeLessThan(512 * 1024);
      expect(() => retention.retain({ output: 'x'.repeat(3 * 1024 * 1024) })).toThrow('confirmed prefix');
    } finally {
      retention.clear();
    }
    expect(budget.snapshot().usedBytes).toBe(0);
  });
  test('falsy cancellation reasons remain cancellation and pre-aborted operation rejection is observed', async () => {
    for (const reason of [null, 0, '']) {
      const channel = new BoundedEventChannel();
      channel.cancel(reason);
      await expect(channel.push({ text: 'must not enqueue' })).rejects.toBeInstanceOf(Error);
      const buffer = new JournalPartBuffer({ appendPartBatch: async () => null } as any, 'e', 'c');
      buffer.cancel(reason);
      await expect(buffer.append({ type: 'text-delta', text: 'must not append' })).rejects.toBeInstanceOf(Error);
      expect(buffer.snapshot().durability).toBe('cancelled');
    }
    const abort = new AbortController();
    abort.abort(null);
    await expect(waitForStreamOperation(Promise.reject(new Error('late storage rejection')), abort.signal)).rejects.toThrow('Stream cancelled');
  });
});
