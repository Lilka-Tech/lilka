import { describe, expect, it } from 'bun:test';
import { WriteTerminalInputUseCase } from '@/server/lilka/terminal/domain/use-cases/write-terminal-input.use-case';

describe('WriteTerminalInputUseCase', () => {
  it('forwards sessionId and data to terminalService.write', () => {
    const calls: Array<{ id: string; data: string }> = [];
    const service = {
      write: (id: string, data: string) => {
        calls.push({ id, data });
      },
    };
    const useCase = new WriteTerminalInputUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    useCase.execute('s-1', 'hello');
    expect(calls).toEqual([{ id: 's-1', data: 'hello' }]);
  });
});
