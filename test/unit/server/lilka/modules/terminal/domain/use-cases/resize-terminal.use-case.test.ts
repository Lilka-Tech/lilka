import { describe, expect, it } from 'bun:test';
import { ResizeTerminalUseCase } from '@/server/lilka/terminal/domain/use-cases/resize-terminal.use-case';

describe('ResizeTerminalUseCase', () => {
  it('forwards sessionId and size to terminalService.resize', () => {
    const calls: Array<{ id: string; cols: number; rows: number }> = [];
    const service = {
      resize: (id: string, size: { cols: number; rows: number }) => {
        calls.push({ id, ...size });
      },
    };
    const useCase = new ResizeTerminalUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    useCase.execute('s-1', { cols: 120, rows: 40 });
    expect(calls).toEqual([{ id: 's-1', cols: 120, rows: 40 }]);
  });
});
