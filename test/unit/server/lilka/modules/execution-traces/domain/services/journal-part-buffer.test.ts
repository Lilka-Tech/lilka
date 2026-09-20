import { describe, expect, it } from 'bun:test';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/application/services/journal-part-buffer';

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
  it('never blocks the caller on write backpressure so the live stream is not stalled', async () => {
    // A stuck/slow persistence write must not delay append(): the same async
    // generator that appends here also yields the chunk to the UI, so blocking
    // here makes tokens arrive in bursts ("text jumping").
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async () => {
          await writeGate; // never resolves until we release it
          return null;
        },
      } as never,
      'execution',
      'call',
    );

    // Append far more than the old queuedBatches>=4 backpressure cap. Each is a
    // tool boundary, which forces an enqueueFlush per append.
    const start = Date.now();
    for (let index = 0; index < 50; index += 1) {
      buffer.append({ type: 'tool-call', toolCallId: `tool-${index}`, toolName: 'noop', input: {} } as never);
    }
    // If append blocked on capacity this loop would hang; assert it returned promptly.
    expect(Date.now() - start).toBeLessThan(1000);

    releaseWrite();
    await buffer.flush();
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
    expect(writes[0].parts[0].payload).toEqual({ type: 'reasoning-delta', text: 'Need to inspect the MCP servers.' });
  });

  it('flushes by serialized byte quota before the part-count quota', async () => {
    const writes: Array<{ parts: Array<{ partIndex: number }> }> = [];
    const journal = {
      appendPartBatch: async (input: (typeof writes)[number]) => {
        writes.push(input);
        return null;
      },
    };
    const buffer = new JournalPartBuffer(journal as never, 'execution-1', 'call-1', 100, 100);
    await buffer.append({ type: 'text-delta', textDelta: 'a'.repeat(80) });
    await buffer.append({ type: 'text-delta', textDelta: 'b'.repeat(80) });
    await buffer.flush();

    expect(writes).toHaveLength(2);
    expect(writes.flatMap((write) => write.parts).map((part) => part.partIndex)).toEqual([0, 1]);
  });

  it('bounds a single oversized UTF-8 tool result including its serialized part wrapper', async () => {
    const writes: Array<{ parts: Array<Record<string, unknown>> }> = [];
    const journal = {
      appendPartBatch: async (input: (typeof writes)[number]) => {
        writes.push(input);
        return null;
      },
    };
    const buffer = new JournalPartBuffer(journal as never, 'execution-1', 'call-1');
    await buffer.append({ type: 'tool-result', toolCallId: 'tool-1', toolName: 'large', output: '€'.repeat(120_000) });
    await buffer.flush();

    expect(writes).toHaveLength(1);
    const serialized = JSON.stringify(writes[0].parts);
    expect(Buffer.byteLength(serialized)).toBeLessThanOrEqual(64 * 1024);
    expect(serialized).toContain('"truncated":true');
    expect(serialized).not.toContain('�');
  });
});
