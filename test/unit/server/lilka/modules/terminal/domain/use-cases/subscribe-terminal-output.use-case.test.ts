import { describe, expect, it, mock } from 'bun:test';
import { SubscribeTerminalOutputUseCase } from '@/server/lilka/terminal/domain/use-cases/subscribe-terminal-output.use-case';

describe('SubscribeTerminalOutputUseCase', () => {
  it('delegates to terminalSessionService.subscribeOutput with replay enabled', async () => {
    async function* mockSubscribe() {
      yield { sessionId: 's-1', data: 'hello' };
    }

    const signal = new AbortController().signal;
    const service = { subscribeOutput: mock().mockReturnValue(mockSubscribe()) };
    const useCase = new SubscribeTerminalOutputUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const results = [];
    for await (const item of useCase.execute('s-1', signal)) {
      results.push(item);
    }

    expect(service.subscribeOutput).toHaveBeenCalledWith('s-1', signal, { replay: true });
    expect(results).toEqual([{ sessionId: 's-1', data: 'hello' }]);
  });
});
