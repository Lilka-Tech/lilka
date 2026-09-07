import { describe, expect, it } from 'bun:test';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/domain/services/journal-part-buffer';

describe('JournalPartBuffer', () => {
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
