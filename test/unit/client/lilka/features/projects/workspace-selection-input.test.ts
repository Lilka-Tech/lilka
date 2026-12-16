import { expect, it } from 'bun:test';
import { toWorkspaceSelectionInput } from '@/client/lilka/features/projects/views/workspace-selection-input';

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
