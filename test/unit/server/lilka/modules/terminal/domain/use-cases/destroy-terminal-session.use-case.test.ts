import { describe, expect, it } from 'bun:test';
import { DestroyTerminalSessionUseCase } from '@/server/lilka/terminal/domain/use-cases/destroy-terminal-session.use-case';

describe('DestroyTerminalSessionUseCase', () => {
  it('delegates to terminalService.destroy', () => {
    const destroyed: string[] = [];
    const service = {
      destroy: (id: string) => {
        destroyed.push(id);
      },
    };
    const useCase = new DestroyTerminalSessionUseCase(
      service as any,
      { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} } as any,
    );

    useCase.execute('s-1');
    expect(destroyed).toEqual(['s-1']);
  });
});
