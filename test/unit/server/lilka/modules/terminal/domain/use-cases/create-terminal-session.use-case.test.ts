import { describe, expect, it, mock } from 'bun:test';
import { CreateTerminalSessionUseCase } from '@/server/lilka/terminal/domain/use-cases/create-terminal-session.use-case';

describe('CreateTerminalSessionUseCase', () => {
  it('creates a terminal only from a TIG-owned project workspace', async () => {
    const prepared = {
      terminalSessionId: 'terminal-1', projectId: 'project-1', tigRootId: 'root-1', scopeId: 'scope-1',
      workspacePath: '/tig/bundle', initialCwd: '/tig/bundle/packages/api', deniedReadPaths: ['/original/packages'],
    };
    const session = { id: 'terminal-1', pid: 123 };
    const terminal = { create: mock().mockReturnValue(session) };
    const workspace = { prepare: mock().mockResolvedValue(prepared), checkpointAndIntegrate: mock().mockResolvedValue(undefined) };
    const broker = { authorize: mock().mockResolvedValue({ PATH: '/wrapper/bin' }), revoke: mock() };
    const useCase = new CreateTerminalSessionUseCase(terminal as any, { info() {} } as any, workspace as any, broker as any);

    const result = await useCase.execute({ projectId: 'project-1', cols: 80, rows: 24, initialRelativePath: 'packages/api' });

    expect(workspace.prepare).toHaveBeenCalledWith({ projectId: 'project-1', cols: 80, rows: 24, initialRelativePath: 'packages/api' });
    expect(terminal.create).toHaveBeenCalledWith(expect.objectContaining({ id: 'terminal-1', cwd: prepared.initialCwd, sandboxRoot: prepared.workspacePath, scopeId: 'scope-1' }));
    expect(result).toBe(session);
  });

  it('does not fall back to an arbitrary cwd when TIG preparation fails', async () => {
    const terminal = { create: mock() };
    const workspace = { prepare: mock().mockRejectedValue(new Error('TIG_NOT_READY')) };
    const useCase = new CreateTerminalSessionUseCase(terminal as any, { info() {} } as any, workspace as any, {} as any);
    await expect(useCase.execute({ projectId: 'project-1', cols: 80, rows: 24 })).rejects.toThrow('TIG_NOT_READY');
    expect(terminal.create).not.toHaveBeenCalled();
  });
});
