import { describe, expect, it } from 'bun:test';
import { DEFAULT_JOURNAL_PART_MAX_BYTES, JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { StreamResourceBudget } from '@/server/shared/helpers/http/stream-resource-budget';

describe('JournalPartBuffer', () => {
  it('queues tool progress without waiting for volume or final stream flush', async () => {
    const batches: Array<{ parts: Array<{ type: string }> }> = [];
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async (batch: any) => {
          batches.push(batch);
        },
      } as any,
      'execution',
      'call',
    );
    await buffer.append({ type: 'tool-call', toolCallId: 'tool', toolName: 'read_curation_sources', input: {} } as any);
    await Promise.resolve();
    expect(batches).toHaveLength(1);
    expect(batches[0]?.parts[0]?.type).toBe('tool-call');
    await buffer.flush();
    expect(batches).toHaveLength(1);
  });

  it('flushes finish-step chunks immediately without waiting for volume or cadence timer', async () => {
    const batches: Array<{ parts: Array<{ type: string }> }> = [];
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async (batch: any) => {
          batches.push(batch);
        },
      } as any,
      'execution',
      'call',
    );
    await buffer.append({ type: 'finish-step', usage: { inputTokens: 1200, outputTokens: 80 } } as any);
    await Promise.resolve();
    expect(batches).toHaveLength(1);
    expect(batches[0]?.parts[0]?.type).toBe('finish-step');
    await buffer.flush();
  });
  it('SC19/SC22 awaits blocked storage with 2000 tool results and charges pending/inflight/input together', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const budget = new StreamResourceBudget(64 * 1024);
    const writes: any[] = [];
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async (batch: any) => {
          await gate;
          writes.push(batch);
        },
      } as any,
      'execution',
      'call',
      16,
      4096,
      { budget },
    );
    let produced = 0;
    const producer = (async () => {
      for (let index = 0; index < 2000; index++) {
        await buffer.append({ type: 'tool-result', toolCallId: `t${index}`, toolName: 'fixture', output: 'value' });
        produced++;
      }
      await buffer.flush();
    })();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(produced).toBeLessThan(30);
    expect(buffer.snapshot().inFlightBatches).toBe(1);
    expect(budget.snapshot().usedBytes).toBeLessThanOrEqual(64 * 1024);
    release();
    await producer;
    expect(writes.flatMap((batch) => batch.parts)).toHaveLength(2000);
    expect(budget.snapshot().usedBytes).toBe(0);
  });

  it('cancel unblocks capacity waits and storage failure cannot become durable success', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const abort = new AbortController();
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async () => {
          await gate;
          throw new Error('SQLITE_FULL');
        },
      } as any,
      'execution',
      'call',
      1,
      4096,
      { signal: abort.signal },
    );
    await buffer.append({ type: 'tool-result', toolCallId: 'first', toolName: 'fixture', output: 'x' });
    await buffer.append({ type: 'tool-result', toolCallId: 'second', toolName: 'fixture', output: 'y' });
    const blocked = buffer.append({ type: 'tool-result', toolCallId: 'third', toolName: 'fixture', output: 'z' });
    abort.abort(new Error('fixture cancelled'));
    await expect(blocked).rejects.toThrow('fixture cancelled');
    expect(buffer.snapshot().durability).toBe('cancelled');
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(buffer.flush()).rejects.toThrow('SQLITE_FULL');
    expect(buffer.snapshot().durability).toBe('failed');
  });

  it('coalesces token-sized chunks into bounded contiguous batches', async () => {
    const writes: Array<{ parts: Array<{ partIndex: number; partId?: string }> }> = [];
    const journal = {
      appendPartBatch: async (input: (typeof writes)[number]) => {
        writes.push(input);
        return null;
      },
    };
    const buffer = new JournalPartBuffer(journal as never, 'execution-1', 'call-1', 16);
    for (let index = 0; index < 100; index += 1) await buffer.append({ type: 'text-delta', textDelta: `${index}` });
    await buffer.flush();

    expect(writes).toHaveLength(7);
    expect(writes.flatMap((write) => write.parts).map((part) => part.partIndex)).toEqual(Array.from({ length: 100 }, (_, index) => index));
    expect(writes.every((write) => write.parts.length <= 16)).toBe(true);
  });

  it('coalesces consecutive reasoning deltas into a single buffered part', async () => {
    const writes: Array<{ parts: Array<{ payload: Record<string, unknown> }> }> = [];
    const journal = {
      appendPartBatch: async (input: (typeof writes)[number]) => {
        writes.push(input);
        return null;
      },
    };
    const buffer = new JournalPartBuffer(journal as never, 'execution-1', 'call-1', 16);
    await buffer.append({ type: 'reasoning-delta', text: 'Need to inspect ' });
    await buffer.append({ type: 'reasoning-delta', text: 'the MCP servers.' });
    await buffer.flush();

    expect(writes).toHaveLength(1);
    expect(writes[0].parts).toHaveLength(1);
    expect(writes[0].parts[0].payload).toMatchObject({
      type: 'reasoning-delta',
      text: 'Need to inspect the MCP servers.',
      journalSource: { streamKey: 'call-1', sourceStart: 0, sourceEnd: 2 },
    });
  });

  it('flushes by serialized byte quota before the part-count quota', async () => {
    const writes: Array<{ parts: Array<{ partIndex: number }> }> = [];
    const journal = {
      appendPartBatch: async (input: (typeof writes)[number]) => {
        writes.push(input);
        return null;
      },
    };
    const buffer = new JournalPartBuffer(journal as never, 'execution-1', 'call-1', 100, 1024);
    await buffer.append({ type: 'text-delta', textDelta: 'a'.repeat(600) });
    await buffer.append({ type: 'text-delta', textDelta: 'b'.repeat(600) });
    await buffer.flush();

    expect(writes).toHaveLength(2);
    expect(writes.flatMap((write) => write.parts).map((part) => part.partIndex)).toEqual([0, 1]);
  });

  it('accepts rich tool results up to the 256 KiB single-part ceiling and rejects payloads exceeding it', async () => {
    expect(DEFAULT_JOURNAL_PART_MAX_BYTES).toBe(256 * 1024);
    const writes: Array<{ parts: Array<Record<string, unknown>> }> = [];
    const journal = {
      appendPartBatch: async (input: (typeof writes)[number]) => {
        writes.push(input);
        return null;
      },
    };
    const buffer = new JournalPartBuffer(journal as never, 'execution-1', 'call-1');
    await buffer.append({ type: 'tool-result', toolCallId: 'tool-rich', toolName: 'search_tools', output: 'x'.repeat(120_000) });
    await buffer.flush();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.parts).toHaveLength(1);

    await expect(buffer.append({ type: 'tool-result', toolCallId: 'tool-oversized', toolName: 'large', output: '€'.repeat(120_000) })).rejects.toThrow(
      'no silent truncation',
    );
    expect(buffer.snapshot().durability).toBe('failed');
  });
  it('flushes a confirmed prefix on cadence without waiting for terminal or a tool', async () => {
    const writes: any[] = [];
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async (batch: any) => {
          writes.push(batch);
        },
      } as any,
      'execution',
      'call',
    );
    await buffer.append({ type: 'reasoning-delta', text: 'slow provider prefix' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(writes).toHaveLength(1);
    expect(buffer.snapshot().durability).toBe('durable');
    await buffer.flush();
  });
});
