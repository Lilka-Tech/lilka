import { describe, expect, it, mock } from 'bun:test';
import { CreateTerminalSessionUseCase } from '@/server/lilka/terminal/domain/use-cases/create-terminal-session.use-case';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';

const selection: WorkspaceSelection = {
  version: 1,
  members: [
    {
      repositoryPath: '/repo',
      repositoryRelativePath: '.',
      worktreePath: '/repo-worktree',
      branch: 'feature/review',
      detached: false,
      managed: true,
    },
  ],
};

describe('CreateTerminalSessionUseCase review selection', () => {
  it('validates and uses an explicit review selection instead of the Cowork workspace', async () => {
    const resolveProjectExecutionPath = mock(async () => '/repo-worktree');
    const resolveExecutionPath = mock(async () => '/cowork-workspace');
    const create = mock((input: Record<string, unknown>) => ({ ...input, pid: 1, createdAt: new Date() }));
    const useCase = new CreateTerminalSessionUseCase(
      { create } as never,
      { info: () => undefined } as never,
      {
        listProjectWorktrees: async () => ({ selection: null }),
        defaultSelection: async () => selection,
        resolveProjectExecutionPath,
        resolveExecutionPath,
      } as never,
    );

    const result = await useCase.execute({ cols: 80, rows: 24, projectId: '00000000-0000-4000-8000-000000000001', selection });

    expect(resolveProjectExecutionPath).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', 'task', expect.stringContaining('terminal-'), selection);
    expect(resolveExecutionPath).not.toHaveBeenCalled();
    expect(result.cwd).toBe('/repo-worktree');
    expect(result.sandboxRoot).toBe('/repo-worktree');
  });
});
