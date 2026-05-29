import { describe, expect, it, mock } from 'bun:test';
import { SubscribeTerminalSessionsUseCase } from '@/server/lilka/terminal/domain/use-cases/subscribe-terminal-sessions.use-case';

describe('SubscribeTerminalSessionsUseCase', () => {
  it('delegates to terminalSessionService.subscribeSessions with signal', async () => {
    async function* generator() {
      yield [{ id: 's-1', pid: 1, cols: 80, rows: 24, cwd: '/tmp', createdAt: new Date() }];
    }

    const signal = new AbortController().signal;
    const subscribeSessions = mock().mockReturnValue(generator());
    const service = { subscribeSessions };
    const useCase = new SubscribeTerminalSessionsUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const iter = useCase.execute(signal);
    const first = await iter.next();

    expect(subscribeSessions).toHaveBeenCalledWith(signal);
    expect(first.done).toBe(false);
    expect(first.value).toHaveLength(1);
    await iter.return(undefined);
  });
});
