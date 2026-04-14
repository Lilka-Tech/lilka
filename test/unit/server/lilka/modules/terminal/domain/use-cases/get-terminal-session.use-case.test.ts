import { describe, expect, it } from 'bun:test';
import { GetTerminalSessionUseCase } from '@/server/lilka/terminal/domain/use-cases/get-terminal-session.use-case';

describe('GetTerminalSessionUseCase', () => {
  it('returns the session when found', () => {
    const session = {
      id: 's-1',
      pid: 1,
      cols: 80,
      rows: 24,
      cwd: '/tmp',
      createdAt: new Date(),
    };
    const service = { get: (_: string) => session };
    const useCase = new GetTerminalSessionUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    expect(useCase.execute('s-1')).toBe(session);
  });

  it('returns undefined when not found', () => {
    const service = { get: (_: string) => undefined };
    const useCase = new GetTerminalSessionUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    expect(useCase.execute('missing')).toBeUndefined();
  });
});
