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
const venue = { resolve: () => 'local' as const } as never;
const cloud = { execute: async () => ({ id: 'cloud-task' }) } as never;

describe('CreateTaskUseCase', () => {
  it('validates inherited command ownership before persistence or worktree creation', async () => {
    const calls: string[] = [];
    const repository = {
      findById: async () => ({ projectId: 'project-1' }),
      create: async () => {
        calls.push('persist');
        return null;
      },
    } as never;
    const validation = {
      validate: async (input: { projectId: string }) => {
        calls.push(`validate:${input.projectId}`);
        throw new Error('Comando não encontrado neste projeto.');
      },
    } as never;
    const worktrees = {
      currentSelection: async () => selection,
      resolveRequest: async () => {
        calls.push('provision');
        return selection;
      },
    } as never;
    const useCase = new CreateTaskUseCase(repository, executor, agencies, steps, logger, projects, worktrees, venue, cloud, validation);
    await expect(
      useCase.execute({
        type: TaskType.COMMAND,
        spawnedByTaskId: 'parent',
        commandId: 'foreign',
        agentId: 'agent',
        workspace: { mode: 'isolated' },
        autoStart: false,
      }),
    ).rejects.toThrow('Comando não encontrado');
    expect(calls).toEqual(['validate:project-1']);
  });
  it('inherits the parent project and workspace selection', async () => {
    let captured: Record<string, unknown> | null = null;
    const repository = {
      findById: async () => ({ id: 'parent', projectId: 'project-1', workspaceSelection: selection }),
      create: async (input: Record<string, unknown>) => (captured = { id: 'child', ...input }),
    } as never;
    const worktrees = { currentSelection: async () => selection } as never;
    const useCase = new CreateTaskUseCase(repository, executor, agencies, steps, logger, projects, worktrees, venue, cloud);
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
      resolveRequest: async () => {
        calls.push('provision');
        return selection;
      },
      removeManagedSelection: async () => {
        calls.push('rollback');
      },
    } as never;
    const useCase = new CreateTaskUseCase(repository, executor, agencies, steps, logger, projects, worktrees, venue, cloud);
    await expect(
      useCase.execute({ type: TaskType.RAW, projectId: 'project-1', workspace: { mode: 'isolated', baseBranches: { '/repo': 'main' } }, autoStart: false }),
    ).rejects.toThrow('db failed');
    expect(calls).toEqual(['provision', 'persist', 'rollback']);
  });
});
