import { describe, expect, it } from 'bun:test';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;

describe('CreateConversationUseCase', () => {
  it('persists the explicitly selected workspace', async () => {
    const projectId = crypto.randomUUID() as UUID;
    const selection = {
      version: 1 as const,
      members: [{ repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/repo', branch: 'main', detached: false, managed: false }],
    };
    let captured: Record<string, unknown> | null = null;
    const repository = { createConversation: async (data: Record<string, unknown>) => (captured = { id: crypto.randomUUID(), ...data }) } as never;
    const worktrees = { currentSelection: async () => selection, resolveRequest: async () => selection, removeManagedSelection: async () => {} } as never;
    const useCase = new CreateConversationUseCase(logger, repository, worktrees, { assertTarget: async () => {} } as never);
    const conversation = await useCase.execute({
      title: 'Projeto',
      kind: 'agent' as never,
      surface: 'chat' as never,
      projectId,
      workspaceSelection: selection,
    });
    expect(conversation.workspaceSelection).toEqual(selection);
  });

  it('forwards a chosen branch name per repository to the worktree service', async () => {
    const projectId = crypto.randomUUID() as UUID;
    const selection = {
      version: 1 as const,
      members: [{ repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/managed', branch: 'minha-feature', detached: false, managed: true }],
    };
    let capturedRequest: { request?: { branchNames?: Record<string, string> } } | null = null;
    const repository = { createConversation: async (data: Record<string, unknown>) => ({ id: crypto.randomUUID(), ...data }) } as never;
    const worktrees = {
      currentSelection: async () => selection,
      resolveRequest: async (input: { request?: { branchNames?: Record<string, string> } }) => {
        capturedRequest = input;
        return selection;
      },
      removeManagedSelection: async () => {},
    } as never;
    const useCase = new CreateConversationUseCase(logger, repository, worktrees, { assertTarget: async () => {} } as never);
    await useCase.execute({
      title: 'Projeto',
      kind: 'agent' as never,
      surface: 'chat' as never,
      projectId,
      workspace: { mode: 'isolated', baseBranches: { '/repo': 'main' }, branchNames: { '/repo': 'minha-feature' } },
    });
    expect(capturedRequest?.request?.branchNames).toEqual({ '/repo': 'minha-feature' });
  });

  it('provisions before persistence and rolls back when persistence fails', async () => {
    const selection = {
      version: 1 as const,
      members: [{ repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/managed', branch: 'lilka/chat-id', detached: false, managed: true }],
    };
    const calls: string[] = [];
    const worktrees = {
      resolveRequest: async () => {
        calls.push('provision');
        return selection;
      },
      removeManagedSelection: async () => {
        calls.push('rollback');
      },
    } as never;
    const repository = {
      createConversation: async () => {
        calls.push('persist');
        throw new Error('db failed');
      },
    } as never;
    const useCase = new CreateConversationUseCase(logger, repository, worktrees, { assertTarget: async () => {} } as never);
    await expect(
      useCase.execute({
        title: 'Projeto',
        kind: 'agent' as never,
        projectId: crypto.randomUUID() as UUID,
        workspace: { mode: 'isolated', baseBranches: { '/repo': 'main' } },
      }),
    ).rejects.toThrow('db failed');
    expect(calls).toEqual(['provision', 'persist', 'rollback']);
  });
});

it('creates a normal conversation in a configured non-Git folder without requesting a Git selection', async () => {
  const calls: string[] = [];
  const repository = { createConversation: async (data: Record<string, unknown>) => ({ id: crypto.randomUUID(), ...data }) } as never;
  const worktrees = {
    listProjectWorktrees: async () => ({ repositories: [], selection: null, workspacePath: '/plain' }),
    currentSelection: async () => {
      throw new Error('must not resolve Git for plain folder');
    },
    resolveRequest: async () => {
      throw new Error('must not resolve Git for plain folder');
    },
  } as never;
  const useCase = new CreateConversationUseCase(logger, repository, worktrees, {
    assertTarget: async () => {
      calls.push('validated');
    },
  } as never);
  const projectId = crypto.randomUUID() as UUID;
  for (const workspace of [undefined, { mode: 'current' as const }]) {
    const result = await useCase.execute({ title: 'Plain chat', kind: 'agent' as never, projectId, workspace });
    expect(result.projectId).toBe(projectId);
    expect(result.workspaceSelection).toBeNull();
  }
  expect(calls).toEqual(['validated', 'validated']);
});
it('does not downgrade an isolated request into a normal non-Git chat', async () => {
  let persisted = false;
  const useCase = new CreateConversationUseCase(
    logger,
    {
      createConversation: async () => {
        persisted = true;
      },
    } as never,
    {
      resolveRequest: async () => {
        throw new Error('No Git repository');
      },
    } as never,
    { assertTarget: async () => {} } as never,
  );
  await expect(
    useCase.execute({ title: 'Isolated', kind: 'agent' as never, projectId: crypto.randomUUID() as UUID, workspace: { mode: 'isolated', baseBranches: {} } }),
  ).rejects.toThrow('No Git repository');
  expect(persisted).toBeFalse();
});
