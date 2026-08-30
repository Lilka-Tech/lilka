import { describe, expect, it } from 'bun:test';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;
const executor = { execute: async () => {} } as never;
const agencies = { queryAgencyById: async () => ({ id: 'agency-1', name: 'Agency', steps: [{ id: 'step-1', agent: { id: 'agent-1' } }] }) } as never;
const steps = { prepareExecutableSteps: (value: unknown[]) => value, rootExecutableSteps: (value: unknown[]) => value } as never;
const projects = { findOne: async () => null } as never;
const selection = {
  version: 1 as const,
  members: [{ repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/repo', branch: 'main', detached: false, managed: false }],
};

describe('CreateTaskUseCase', () => {
  it('inherits the parent project and workspace selection', async () => {
    let captured: Record<string, unknown> | null = null;
    const repository = {
      findById: async () => ({ id: 'parent', projectId: 'project-1', workspaceSelection: selection }),
      create: async (input: Record<string, unknown>) => (captured = { id: 'child', ...input }),
    } as never;
    const worktrees = { defaultSelection: async () => selection } as never;
    const useCase = new CreateTaskUseCase(repository, executor, agencies, steps, logger, projects, worktrees);
    await useCase.execute({ type: TaskType.RAW, spawnedByTaskId: 'parent', autoStart: false });
    expect(captured).toMatchObject({ projectId: 'project-1', workspaceSelection: selection });
  });

  it('provisions a new worktree before persistence and rolls it back on failure', async () => {
    const calls: string[] = [];
    const repository = {
      findById: async () => null,
      create: async () => {
        calls.push('persist');
        throw new Error('db failed');
      },
    } as never;
    const worktrees = {
      createManagedSelection: async () => {
        calls.push('provision');
        return selection;
      },
      removeManagedSelection: async () => {
        calls.push('rollback');
      },
    } as never;
    const useCase = new CreateTaskUseCase(repository, executor, agencies, steps, logger, projects, worktrees);
    await expect(
      useCase.execute({ type: TaskType.RAW, projectId: 'project-1', newWorktreeBaseBranches: { '/repo': 'main' }, autoStart: false }),
    ).rejects.toThrow('db failed');
    expect(calls).toEqual(['provision', 'persist', 'rollback']);
  });
});
