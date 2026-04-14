import { describe, expect, it } from 'bun:test';
import { ListTerminalSessionsUseCase } from '@/server/lilka/terminal/domain/use-cases/list-terminal-sessions.use-case';

describe('ListTerminalSessionsUseCase', () => {
  it('returns sessions from terminalService.list', () => {
    const sessions = [
      { id: 's-1', pid: 1, cols: 80, rows: 24, cwd: '/tmp', createdAt: new Date() },
      { id: 's-2', pid: 2, cols: 80, rows: 24, cwd: '/tmp', createdAt: new Date() },
    ];
    const service = { list: () => sessions };
    const useCase = new ListTerminalSessionsUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = useCase.execute();
    expect(result).toBe(sessions);
  });
});
