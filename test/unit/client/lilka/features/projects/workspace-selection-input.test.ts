import { expect, it } from 'bun:test';
import { selectProjectWorkspace, toWorkspaceSelectionInput } from '@/client/lilka/features/projects/views/workspace-selection-input';

it('keeps workspace query input bounded regardless of conversation assignment history', () => {
  const selection = {
    repositoryPath: '/project',
    repositoryRelativePath: '.',
    worktreePath: '/project',
    branch: 'main',
    detached: false,
    managed: true,
    baseBranch: 'main',
    baseSha: 'abc123',
    createdAt: '2026-09-05T00:00:00Z',
  };
  const descriptor = {
    ...selection,
    isMain: true,
    assignedTo: Array.from({ length: 1000 }, (_, i) => ({ kind: 'conversation', id: String(i), label: 'Long conversation title ' + i })),
  };
  const input = toWorkspaceSelectionInput(descriptor);
  expect(input).toEqual(selection);
  expect(JSON.stringify(input).length).toBeLessThan(500);
  expect(input).not.toHaveProperty('assignedTo');
  expect(input).not.toHaveProperty('isMain');
});

it('activates a managed worktree without changing the other repository or copying assignment history', () => {
  const main = { repositoryPath: '/project/a', repositoryRelativePath: 'a', worktreePath: '/project/a', branch: 'main', detached: false, managed: false };
  const other = { ...main, repositoryPath: '/project/b', repositoryRelativePath: 'b', worktreePath: '/project/b' };
  const managed = { ...main, worktreePath: '/managed/a', branch: 'lilka/task-a', managed: true, assignedTo: [{ id: 'private-history' }] };
  const repositories = [
    { repositoryPath: main.repositoryPath, worktrees: [main, managed] },
    { repositoryPath: other.repositoryPath, worktrees: [other] },
  ];
  const current = { version: 1 as const, members: [main, other] };
  const next = selectProjectWorkspace(current, repositories, managed);
  expect(next?.members).toEqual([toWorkspaceSelectionInput(managed), other]);
  expect(current.members[0]).toBe(main);
  expect(next?.members[0]).not.toHaveProperty('assignedTo');
  expect(selectProjectWorkspace(next, repositories, managed)).toBeNull();
  expect(selectProjectWorkspace(current, repositories, { ...managed, repositoryPath: '/foreign' })).toBeNull();
  expect(selectProjectWorkspace(current, repositories, { ...managed, worktreePath: '/foreign' })).toBeNull();
  expect(selectProjectWorkspace({ ...current, members: [main, main] }, repositories, managed)).toBeNull();
});
