import { describe, expect, it } from 'bun:test';
import { SubscribeTerminalOutputUseCase } from '@/server/lilka/terminal/domain/use-cases/subscribe-terminal-output.use-case';

describe('SubscribeTerminalOutputUseCase', () => {
  it('yields buffered data and stops cleanly when the session disappears', async () => {
    let listener: ((data: string) => void) | null = null;
    const offCalls: Array<(data: string) => void> = [];
    let sessionAlive = true;

    const service = {
      onData: (_: string, cb: (data: string) => void) => {
        listener = cb;
      },
      offData: (_: string, cb: (data: string) => void) => {
        offCalls.push(cb);
      },
      get: (_: string) => (sessionAlive ? { id: 's-1' } : undefined),
    };

    const useCase = new SubscribeTerminalOutputUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const iter = useCase.execute('s-1');

    // Prime the generator so onData is registered
    const firstPromise = iter.next();
    await new Promise((r) => setTimeout(r, 0));

    listener?.('hello');
    const first = await firstPromise;
    expect(first.done).toBe(false);
    expect(first.value).toEqual({ sessionId: 's-1', data: 'hello' });

    // Kill the session before requesting the next value — the generator
    // should observe the missing session, exit the outer loop, run the
    // finally block (offData), and complete.
    sessionAlive = false;
    const endResult = await iter.next();
    expect(endResult.done).toBe(true);
    expect(offCalls.length).toBe(1);
  });
});
