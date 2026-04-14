import { describe, expect, it } from 'bun:test';
import { CreateTerminalSessionUseCase } from '@/server/lilka/terminal/domain/use-cases/create-terminal-session.use-case';

describe('CreateTerminalSessionUseCase', () => {
  it('delegates to terminalService.create', () => {
    const session = {
      id: 's-1',
      pid: 123,
      cols: 80,
      rows: 24,
      cwd: '/tmp',
      createdAt: new Date(),
    };
    const service = { create: (_: unknown) => session };
    const useCase = new CreateTerminalSessionUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = useCase.execute({ cols: 80, rows: 24, cwd: '/tmp' });
    expect(result).toBe(session);
  });
});
