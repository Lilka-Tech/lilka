import { describe, expect, it } from 'bun:test';
import { createTerminalInputQueue } from '@/client/lilka/features/code/components/organisms/TerminalView/terminal-input-queue';

describe('terminal input delivery', () => {
  it('serializes writes despite inverted transport latency and preserves control bytes', async () => {
    const arrival: string[] = [];
    let active = 0;
    let peak = 0;
    const queue = createTerminalInputQueue(
      async (data) => {
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, data === '4' ? 15 : 0));
        arrival.push(data);
        active--;
      },
      () => {
        throw new Error('unexpected failure');
      },
    );
    const values = ['4', '2', '\x1b[200~echo QA\n\x1b[201~', '\x03', '\r'];
    await Promise.all(values.map((value) => queue.enqueue(value)));
    expect(arrival).toEqual(values);
    expect(peak).toBe(1);
  });

  it('reports uncertain delivery once, never retries and pauses pending input', async () => {
    const calls: string[] = [];
    const errors: unknown[] = [];
    const failure = new Error('transport failed');
    const queue = createTerminalInputQueue(
      async (data) => {
        calls.push(data);
        throw failure;
      },
      (error) => {
        errors.push(error);
        throw new Error('reporter failed');
      },
    );
    await Promise.all([queue.enqueue('a'), queue.enqueue('b')]);
    await queue.enqueue('\r');
    expect(calls).toEqual(['a']);
    expect(errors).toEqual([failure]);
  });

  it('drops queued input when the view is disposed without replay into another session', async () => {
    const calls: string[] = [];
    let release!: () => void;
    const queue = createTerminalInputQueue(
      async (data) => {
        calls.push(data);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      },
      () => {},
    );
    const first = queue.enqueue('a');
    await Promise.resolve();
    const second = queue.enqueue('b');
    queue.dispose();
    release();
    await Promise.all([first, second, queue.enqueue('c')]);
    expect(calls).toEqual(['a']);
  });
});
