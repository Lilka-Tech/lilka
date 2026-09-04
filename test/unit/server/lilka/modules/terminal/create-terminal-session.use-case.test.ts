import { describe, expect, it, mock } from 'bun:test';
import { CreateTerminalSessionUseCase } from '@/server/lilka/terminal/domain/use-cases/create-terminal-session.use-case';

describe('CreateTerminalSessionUseCase', () => {
  it('opens the terminal in the explicit checkout path from the UI', async () => {
    const resolveInteractiveTerminalPath = mock(async () => '/repo-worktree');
    const create = mock((input: Record<string, unknown>) => ({ ...input, pid: 1, createdAt: new Date() }));
    const useCase = new CreateTerminalSessionUseCase(
      { create } as never,
      { info: () => undefined } as never,
      { resolveInteractiveTerminalPath } as never,
    );

    const result = await useCase.execute({
      cols: 80,
      rows: 24,
      projectId: '00000000-0000-4000-8000-000000000001',
      worktreePath: '/repo-worktree',
      repositoryPath: '/repo',
    });

    expect(resolveInteractiveTerminalPath).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', {
      worktreePath: '/repo-worktree',
      repositoryPath: '/repo',
      selection: undefined,
    });
    expect(result.cwd).toBe('/repo-worktree');
    expect(result.sandboxRoot).toBe('/repo-worktree');
  });

  it('delegates checkout resolution to the worktree service without task bundles', async () => {
    const resolveInteractiveTerminalPath = mock(async () => '/repo-worktree');
    const create = mock((input: Record<string, unknown>) => ({ ...input, pid: 1, createdAt: new Date() }));
    const useCase = new CreateTerminalSessionUseCase(
      { create } as never,
      { info: () => undefined } as never,
      { resolveInteractiveTerminalPath } as never,
    );

    await useCase.execute({ cols: 80, rows: 24, projectId: '00000000-0000-4000-8000-000000000001', repositoryPath: '/repo' });

    expect(resolveInteractiveTerminalPath).toHaveBeenCalled();
  });
});
